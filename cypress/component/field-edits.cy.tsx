import { mount } from 'cypress/react';
import { Harness, stubRpc, board } from '../support/harness';
const review = 'a'.repeat(64),
  summary = {
    id: 'summary',
    value: board.issues[0].summary,
    display: board.issues[0].summary,
    required: true,
    choices: [],
    review,
  };
const button = (name: string) => cy.contains('[role="button"]', name);
describe('Edit issue fields', () => {
  for (const [index, transport] of (['rest', 'mcp', 'twg'] as const).entries()) {
    it(transport + ' saves only changed fields and refreshes the issue', () => {
      cy.viewport(index === 1 ? 390 : 1280, 800);
      stubRpc();
      let title = summary.value;
      cy.intercept('POST', '/__rpc/board.read', (req) =>
        req.reply({ ...board, issues: [{ ...board.issues[0], summary: title }] }),
      );
      cy.intercept('POST', '/__rpc/fields.read', { fields: [summary] });
      cy.intercept('POST', '/__rpc/fields.save', (req) => {
        expect(req.body.changes).to.deep.equal([
          { id: 'summary', value: 'Revised summary', review },
        ]);
        title = 'Revised summary';
        req.reply({
          operation: {
            kind: 'fields',
            id: req.body.operationId,
            issueKey: 'TEST-1',
            state: 'confirmed',
            createdAt: 1,
            updatedAt: 2,
          },
        });
      }).as('save');
      mount(<Harness transport={transport} twgWrites mcpWrites />);
      cy.get('[aria-label^="Open details for TEST-1:"]').click();
      button('Edit fields').click();
      button('Save changes').should('have.attr', 'aria-disabled', 'true');
      cy.get('[aria-label="Summary"]').clear().type('Temporary').clear().type(summary.value);
      button('Save changes').should('have.attr', 'aria-disabled', 'true');
      cy.get('[aria-label="Summary"]').clear().type('Revised summary');
      button('Save changes').click();
      cy.wait('@save');
      cy.get('[aria-label^="Open details for TEST-1:"]')
        .should('have.attr', 'aria-label')
        .and('include', 'Revised summary');
    });
  }

  for (const outcome of ['failed', 'unknown'] as const)
    it('handles a ' + outcome + ' save without replaying it', () => {
      cy.viewport(1280, 800);
      stubRpc();
      let current = summary;
      cy.intercept('POST', '/__rpc/fields.read', (req) => req.reply({ fields: [current] }));
      cy.intercept('POST', '/__rpc/fields.save', (req) => {
        current = { ...summary, value: 'Changed by someone else' };
        req.reply({
          operation: {
            kind: 'fields',
            id: req.body.operationId,
            issueKey: 'TEST-1',
            state: outcome,
            createdAt: 1,
            updatedAt: 2,
          },
          ...(outcome === 'failed'
            ? { errorMessage: 'Summary changed in Jira. Reload fields.' }
            : {}),
        });
      }).as('save');
      mount(<Harness />);
      cy.get('[aria-label^="Open details for TEST-1:"]').click();
      button('Edit fields').click();
      cy.get('[aria-label="Summary"]').clear().type('Proposed summary');
      button('Save changes').click();
      cy.wait('@save');
      cy.get('[aria-label="Summary"]').should('have.value', 'Proposed summary');
      if (outcome === 'unknown')
        button('Save changes').should('have.attr', 'aria-disabled', 'true');
      button('Reload fields').click();
      cy.get('[aria-label="Summary"]').should('have.value', 'Changed by someone else');
      button('Save changes').should('have.attr', 'aria-disabled', 'true');
      cy.get('@save.all').should('have.length', 1);
    });
  it('clears the panel after the confirmed assignee change removes the issue from the board', () => {
    cy.viewport(1280, 800);
    stubRpc();
    let reassigned = false;
    cy.intercept('POST', '/__rpc/board.read', (req) =>
      req.reply({ ...board, issues: reassigned ? [board.issues[1]] : board.issues }),
    );
    cy.intercept('POST', '/__rpc/fields.read', {
      fields: [
        {
          ...summary,
          id: 'assignee',
          value: 'me',
          display: 'Current user',
          choices: [{ value: 'other', label: 'Other user' }],
        },
      ],
    });
    cy.intercept('POST', '/__rpc/fields.save', (req) => {
      expect(req.body.changes[0]).to.include({ id: 'assignee', value: 'other' });
      reassigned = true;
      req.reply({
        operation: {
          kind: 'fields',
          id: req.body.operationId,
          issueKey: 'TEST-1',
          state: 'confirmed',
          createdAt: 1,
          updatedAt: 2,
        },
      });
    }).as('save');
    mount(<Harness mode="panel" />);
    cy.get('[aria-label^="Open details for TEST-1:"]').click();
    button('Edit fields').click();
    cy.get('[aria-label="Assignee: Current user"]').click();
    cy.get('[aria-label="Other user"]').click();
    button('Save changes').click();
    cy.wait('@save');
    cy.contains('Nothing selected').should('be.visible');
    cy.get('[aria-label^="Open details for TEST-1:"]').should('not.exist');
  });
});

it('searches inside Assignee and chooses a due date across a month boundary', () => {
  cy.viewport(390, 844);
  stubRpc();
  const base = { required: false, review, choices: [] };
  cy.intercept('POST', '/__rpc/fields.read', {
    fields: [
      { ...base, id: 'duedate', value: '2027-01-31', display: '2027-01-31' },
      { ...base, id: 'assignee', value: '', display: '' },
    ],
  });
  cy.intercept('POST', '/__rpc/fields.users', (req) => {
    expect(req.body.key).to.equal('TEST-1');
    req.reply([{ value: 'user-2', label: 'Mel Lee' }]);
  });
  mount(<Harness preview />);
  cy.get('[aria-label^="Open details for TEST-1:"]').click();
  button('Edit fields').click();
  cy.get('[aria-label="Find assignable users"]').should('not.exist');
  cy.get('[aria-label="Assignee: Unassigned"]').click();
  cy.get('[aria-label="Find assignable users"]').type('mel');
  cy.get('[aria-label="Mel Lee"]').click();
  cy.get('[aria-label="Assignee: Mel Lee"]').should('be.visible');
  cy.get('[aria-label="Find assignable users"]').should('not.exist');
  cy.get('[aria-label="Choose due date"]').click();
  cy.get('[aria-label="Next month"]').click();
  cy.get('[aria-label="2027-02-01"]').click();
  cy.get('[aria-label="Due date"]').should('have.value', '2027-02-01');
  cy.get('[aria-label="Choose due date"]').click();
  cy.get('[aria-label="Previous month"]').click();
  cy.get('[aria-label="2027-01-31"]').click();
  cy.get('[aria-label="Assignee: Mel Lee"]').click();
  cy.get('[aria-label="Find assignable users"]').should('have.value', '');
  cy.get('[aria-label="Unassigned"]').click();
  button('Save changes').should('have.attr', 'aria-disabled', 'true');
});
