import { mount } from 'cypress/react';
import { board, Harness, issue, stubRpc } from '../support/harness';
const control = (label: string) => cy.get('[aria-label="' + label + '"]');
const checkbox = (key: string) => cy.get('[role="checkbox"][aria-label^="' + key + ' "]');

for (const transport of ['rest', 'mcp', 'twg'] as const) {
  it(transport + ' reviews only visible editable issues and rechecks before confirming', () => {
    cy.viewport(transport === 'mcp' ? 390 : 1280, 844);
    stubRpc();
    let label = 'alpha';
    cy.intercept('POST', '/__rpc/fields.read', (req) => {
      expect(req.body.key).to.equal('TEST-1');
      req.reply({
        fields: [
          {
            id: 'labels',
            value: label,
            display: label,
            review: label.padEnd(64, '0'),
            choices: [],
            required: false,
          },
        ],
      });
    }).as('read');
    cy.intercept('POST', '/__rpc/fields.queue-batch', (req) => {
      const { rows, batchId } = req.body;
      expect(rows).to.have.length(1);
      expect(rows[0].key).to.equal('TEST-1');
      expect(rows[0].change).to.deep.equal({
        id: 'labels',
        review: 'beta'.padEnd(64, '0'),
        value: 'beta qa',
      });
      req.reply({
        body: [
          {
            key: 'TEST-1',
            operation: {
              id: rows[0].operationId,
              batchId,
              issueKey: 'TEST-1',
              kind: 'fields',
              state: 'confirmed',
              createdAt: 1,
              updatedAt: 2,
            },
          },
        ],
      });
    }).as('queue');
    mount(<Harness transport={transport} twgWrites mcpWrites preview />);
    control('Bulk actions').click();
    cy.get('[data-testid="popover-Bulk actions"]').should('not.exist');
    checkbox('TEST-1').focus();
    cy.realPress(transport === 'mcp' ? 'Enter' : 'Space');
    checkbox('TEST-1').should('have.attr', 'aria-checked', 'true');
    checkbox('TEST-2').click();
    control('Search issues').type('TEST-1');
    control('Filters (1)').should('contain.text', '1');
    control('Bulk actions').click();
    cy.contains('1 outside current results').should('be.visible');
    control('Label to add').type('qa');
    control('Preview changes').click();
    cy.contains('Hidden by current filters.').should('be.visible');
    cy.contains('alpha → alpha qa').should('be.visible');
    cy.then(() => {
      label = 'beta';
    });
    control('Apply to 1 issue').click();
    cy.contains('The preview changed.', { matchCase: false }).should('be.visible');
    cy.contains('beta → beta qa').should('be.visible');
    control('Apply to 1 issue').click();
    cy.wait('@queue');
    cy.get('@queue.all').should('have.length', 1);
    cy.contains('Track each issue in Jira operations.').should('be.visible');
    cy.get('@read.all').should('have.length', 3);
  });
}
for (const transport of ['rest', 'mcp', 'twg'] as const) {
  it(transport + ' submits only the reviewed transitions and values for included issues', () => {
    cy.viewport(transport === 'mcp' ? 390 : 1280, 900);
    stubRpc();
    const issues = Array.from({ length: 4 }, (_, i) => issue('TEST-' + (i + 1)));
    cy.intercept('POST', '/__rpc/board.read', { ...board, issues });
    const base = {
      column: 'IN PROGRESS',
      id: '5',
      statusId: '2',
      name: 'Start',
      statusName: 'Developing',
      review: 'a'.repeat(64),
      fields: [],
      required: [],
    };
    const resolve = {
      ...base,
      id: '9',
      statusId: '3',
      name: 'Accept',
      statusName: 'Ready for QA',
      review: 'b'.repeat(64),
      fields: [
        {
          id: 'resolution',
          name: 'Resolution',
          required: true,
          kind: 'choice',
          choices: [{ value: 'fix', label: 'Fixed', payload: { id: 'fix' } }],
        },
      ],
      required: ['Resolution'],
    };
    let changed = false;
    cy.intercept('POST', '/__rpc/issue.transitions.preview', (req) =>
      req.reply({
        sourceStatusId: '1',
        options:
          req.body.key === 'TEST-2'
            ? [base, resolve]
            : req.body.key === 'TEST-3'
              ? []
              : [{ ...base, review: changed ? 'c'.repeat(64) : base.review }],
      }),
    );
    cy.intercept('POST', '/__rpc/issue.transitions.queue-batch', (req) => {
      const { rows, batchId } = req.body;
      expect(
        rows.map((r: { key: string; transitionId: string; statusId: string; fields: unknown }) => [
          r.key,
          r.transitionId,
          r.statusId,
          r.fields,
        ]),
      ).to.deep.equal([
        ['TEST-1', '5', '2', {}],
        ['TEST-2', '9', '3', { resolution: 'fix' }],
      ]);
      req.reply({
        body: rows.map((r: { key: string; operationId: string }) => ({
          key: r.key,
          operation: {
            id: r.operationId,
            issueKey: r.key,
            kind: 'move',
            batchId,
            state: r.key === 'TEST-1' ? 'confirmed' : 'failed',
            createdAt: 1,
            updatedAt: 2,
          },
        })),
      });
    }).as('queueMoves');
    mount(<Harness transport={transport} twgWrites mcpWrites preview />);
    control('Bulk actions').click();
    for (const item of issues) checkbox(item.key).click();
    control('Bulk actions').click();
    control('Edit fields').focus();
    cy.realPress('ArrowRight');
    control('Move to column').should('have.attr', 'aria-selected', 'true');
    cy.get('[aria-label^="Destination column:"]').click();
    control('IN PROGRESS').click();
    control('Preview changes').click();
    cy.contains('No available transition').should('be.visible');
    cy.get('[role="radiogroup"][aria-label="Transition for TEST-2"]')
      .scrollIntoView()
      .within(() => {
        control('Accept → Ready for QA').should('be.visible').click();
      });
    cy.contains('Required: Resolution').should('be.visible');
    control('Resolution: Not selected').click();
    cy.contains('Fixed').click();
    control('Include TEST-4').click();
    cy.contains('2 ready · 2 excluded').should('be.visible');
    cy.then(() => {
      changed = true;
    });
    control('Move 2 issues').click();
    cy.contains('The preview changed.').should('be.visible');
    cy.get('@queueMoves.all').should('have.length', 0);
    control('Move 2 issues').click();
    cy.wait('@queueMoves');
    cy.contains('Track each issue in Jira operations.').should('be.visible');
    cy.get('[data-testid="popover-Bulk actions"]').within(() => {
      cy.contains('Confirmed');
      cy.contains('Failed');
    });
  });
}
it('limits selection to 20 and excludes a removed issue after refresh', () => {
  cy.viewport(1280, 844);
  stubRpc();
  let issues = Array.from({ length: 21 }, (_, i) => issue('TEST-' + (i + 1)));
  cy.intercept('POST', '/__rpc/board.read', (req) => req.reply({ ...board, issues })).as('board');
  mount(<Harness />);
  control('Bulk actions').click();
  cy.get('[data-testid="popover-Bulk actions"]').should('not.exist');
  for (let i = 1; i <= 20; i++)
    checkbox('TEST-' + i)
      .scrollIntoView()
      .click();
  checkbox('TEST-21').should('have.attr', 'aria-disabled', 'true');
  cy.then(() => {
    issues = issues.slice(1);
  });
  control('Refresh').click();
  control('Bulk actions').click();
  cy.contains('1 outside current results').should('be.visible');
  control('Clear selection').click();
  checkbox('TEST-2').should('have.attr', 'aria-checked', 'false');
  control('Bulk actions').click();
  cy.get('[data-testid="popover-Bulk actions"]').should('not.exist');
  cy.get('[role="checkbox"]').should('not.exist');
});

// Generated with Cypress Author, 2026-12-06.
it('applies the selected priority using each issue’s own Jira option ID', () => {
  cy.viewport(390, 844);
  stubRpc();
  cy.intercept('POST', '/__rpc/fields.read', (req) => {
    const id = req.body.key === 'TEST-1' ? '10' : '20';
    req.reply({
      fields: [
        {
          id: 'priority',
          value: '1',
          display: 'Low',
          review: 'a'.repeat(64),
          required: true,
          choices: [{ value: id, label: 'High' }],
        },
      ],
    });
  });
  cy.intercept('POST', '/__rpc/fields.queue-batch', (req) => {
    expect(
      req.body.rows.map((row: { key: string; change: { value: string } }) => [
        row.key,
        row.change.value,
      ]),
    ).to.deep.equal([
      ['TEST-1', '10'],
      ['TEST-2', '20'],
    ]);
    req.reply({
      body: req.body.rows.map((row: { key: string; operationId: string }) => ({
        key: row.key,
        operation: {
          id: row.operationId,
          batchId: req.body.batchId,
          issueKey: row.key,
          kind: 'fields',
          state: 'queued',
          createdAt: 1,
          updatedAt: 1,
        },
      })),
    });
  }).as('queue');
  mount(<Harness preview />);
  control('Bulk actions').click();
  checkbox('TEST-1').click();
  checkbox('TEST-2').click();
  control('Bulk actions').click();
  cy.get('[aria-label^="Field change:"]').click();
  control('Change priority').click();
  cy.get('[aria-label^="Priority:"]').click();
  control('High').click();
  control('Preview changes').click();
  cy.contains('2 ready · 0 excluded').should('be.visible');
  control('Apply to 2 issues').click();
  cy.wait('@queue');
});

it('grows to fit preview rows and scrolls only when the viewport runs out of space', () => {
  cy.viewport(1280, 1000);
  stubRpc();
  const issues = Array.from({ length: 6 }, (_, i) => issue('TEST-' + (i + 1)));
  cy.intercept('POST', '/__rpc/board.read', { ...board, issues });
  cy.intercept('POST', '/__rpc/fields.read', {
    fields: [
      {
        id: 'labels',
        value: 'alpha',
        display: 'alpha',
        review: 'a'.repeat(64),
        choices: [],
        required: false,
      },
    ],
  });
  mount(<Harness preview />);
  control('Bulk actions').click();
  for (const item of issues) checkbox(item.key).scrollIntoView().click();
  control('Bulk actions').click();
  control('Label to add').type('qa');
  control('Preview changes').click();
  control('Apply to 6 issues').should('be.visible');
  const panel = () => cy.get('[data-testid="popover-Bulk actions"]');
  const overflows = (el: HTMLElement) =>
    Array.from(el.querySelectorAll<HTMLElement>('*')).some(
      (node) =>
        ['auto', 'scroll'].includes(getComputedStyle(node).overflowY) &&
        node.scrollHeight > node.clientHeight + 1,
    );
  panel().should(($el) => {
    expect($el[0].clientHeight).to.be.greaterThan(520);
    expect(overflows($el[0])).to.equal(false);
  });
  cy.viewport(390, 640);
  panel().should(($el) => {
    expect($el[0].getBoundingClientRect().bottom).to.be.at.most(640);
    expect(overflows($el[0])).to.equal(true);
  });
  control('Apply to 6 issues').scrollIntoView().should('be.visible');
});

it('Shift-click selects a visible range in either direction without highlighting ticket text', () => {
  cy.viewport(1280, 900);
  stubRpc();
  const issues = Array.from({ length: 6 }, (_, i) => issue('TEST-' + (i + 1)));
  cy.intercept('POST', '/__rpc/board.read', { ...board, issues });
  mount(<Harness preview />);
  cy.get('[data-testid="issue-card-TEST-1"]').should('be.visible');
  control('Bulk actions').click();
  checkbox('TEST-1').click();
  checkbox('TEST-5').click();
  checkbox('TEST-2').contains('An example issue').click({ shiftKey: true });
  for (const item of issues.slice(0, 5))
    checkbox(item.key).should('have.attr', 'aria-checked', 'true');
  cy.window().then((win) => expect(win.getSelection()?.toString()).to.equal(''));
  checkbox('TEST-6').click({ shiftKey: true });
  for (const key of ['TEST-1', 'TEST-5', 'TEST-6'])
    checkbox(key).should('have.attr', 'aria-checked', 'true');
  for (const key of ['TEST-2', 'TEST-3', 'TEST-4'])
    checkbox(key).should('have.attr', 'aria-checked', 'false');
});

it('keeps checked tickets when Bulk actions is dismissed so more can be selected', () => {
  cy.viewport(1280, 900);
  stubRpc();
  mount(<Harness preview />);
  control('Bulk actions').click();
  checkbox('TEST-1').click();
  control('Bulk actions').click();
  control('Close Bulk actions').click();
  checkbox('TEST-1').should('have.attr', 'aria-checked', 'true');
  checkbox('TEST-2').click();
  control('Bulk actions').click();
  cy.contains('2 of 20 selected').should('be.visible');
  control('Dismiss Bulk actions').click('topLeft');
  checkbox('TEST-1').should('have.attr', 'aria-checked', 'true');
  checkbox('TEST-2').should('have.attr', 'aria-checked', 'true');
  control('Bulk actions').click();
  control('Clear selection').click();
  cy.get('[role="checkbox"][aria-checked="true"]').should('not.exist');
  checkbox('TEST-1').should('be.visible');
});

it('keeps the last ticket’s workflow choices inside a scrolled compact review', () => {
  cy.viewport(390, 640);
  stubRpc();
  const issues = Array.from({ length: 8 }, (_, i) => issue('TEST-' + (i + 1), 'Ticket ' + (i + 1)));
  cy.intercept('POST', '/__rpc/board.read', { ...board, issues });
  const option = {
    column: 'DONE',
    id: '5',
    statusId: '3',
    name: 'Resolve',
    statusName: 'Done',
    review: 'a'.repeat(64),
    fields: [],
    required: [],
  };
  cy.intercept('POST', '/__rpc/issue.transitions.preview', {
    sourceStatusId: '1',
    options: [option, { ...option, id: '6', name: 'Close', review: 'b'.repeat(64) }],
  });
  mount(<Harness preview />);
  control('Bulk actions').click();
  for (const item of issues) checkbox(item.key).scrollIntoView().click();
  control('Bulk actions').click();
  control('Move to column').click();
  cy.get('[aria-label^="Destination column:"]').click();
  control('DONE').click();
  control('Preview changes').click();
  cy.contains('8 need input');
  const group = '[role="radiogroup"][aria-label="Transition for TEST-8"]';
  cy.get(group)
    .scrollIntoView()
    .within(() => control('Close → Done').click());
  cy.get(group).within(() => control('Close → Done').should('have.attr', 'aria-checked', 'true'));
  control('Move 1 issue').scrollIntoView().should('be.visible');
});
