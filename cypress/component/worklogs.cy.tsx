import { mount } from 'cypress/react';
import { Harness, stubRpc } from '../support/harness';
describe('Manual worklogs', () => {
  it('reviews explicit time and the connection before sending once', () => {
    cy.viewport(1280, 860);
    stubRpc();
    const scope = { site: 'https://example.atlassian.net', accountId: 'alice', revision: 'test' };
    cy.intercept('POST', '/__rpc/worklogs.list', { scope, rows: [], next: null, canWrite: true });
    cy.intercept('POST', '/__rpc/worklogs.add', (req) => {
      expect(req.body.scope).to.deep.equal(scope);
      expect(req.body.entry.minutes).to.eq(35);
      expect(req.body.entry.estimate).to.eq('leave');
      req.reply({
        kind: 'worklog',
        id: req.body.id,
        issueKey: 'TEST-1',
        state: 'confirmed',
        createdAt: 1,
        updatedAt: 2,
        resultId: '123',
      });
    }).as('send');
    mount(<Harness />);
    cy.get('[aria-label^="Open details for TEST-1:"]').click();
    cy.get('[aria-label="Worklogs"]').click();
    cy.get('[aria-label="Log time"]').click();
    cy.get('[aria-label="Review worklog"]').should('have.attr', 'aria-disabled', 'true');
    cy.get('[aria-label="Duration in minutes"]').type('35');
    cy.get('[aria-label="Review worklog"]').click();
    cy.contains('TEST-1 · 35 min').should('be.visible');
    cy.contains(scope.site + ' · alice').should('be.visible');
    cy.get('@send.all').should('have.length', 0);
    cy.get('[aria-label="Log time in Jira"]').click();
    cy.wait('@send');
    cy.contains('Time logged in Jira.').should('be.visible');
    cy.get('@send.all').should('have.length', 1);
  });
});

describe('Local work timer', () => {
  for (const [index, transport] of (['rest', 'mcp', 'twg'] as const).entries()) {
    it(transport + ' stops locally and submits the corrected duration only after review', () => {
      cy.viewport(index === 1 ? 390 : 1280, 860);
      stubRpc();
      const scope = { site: 'https://example.atlassian.net', accountId: 'alice', revision: 'test' };
      cy.intercept('POST', '/__rpc/worklogs.list', { scope, rows: [], next: null, canWrite: true });
      cy.intercept('POST', '/__rpc/worklogs.add', (req) => {
        expect(req.body.scope).to.deep.equal(scope);
        expect(req.body.entry.minutes).to.eq(7);
        req.reply({
          kind: 'worklog',
          id: req.body.id,
          issueKey: 'TEST-1',
          state: 'confirmed',
          createdAt: 1,
          updatedAt: 2,
          resultId: '123',
        });
      }).as('send');
      mount(<Harness transport={transport} twgWrites mcpWrites />);
      const click = (label: string) => cy.get('[aria-label="' + label + '"]').click();
      cy.get('[aria-label^="Open details for TEST-1:"]').click();
      click('Worklogs');
      click('Start timer');
      click('Pause timer');
      cy.contains('Timer paused').should('be.visible');
      click('Resume timer');
      click('Stop and review');
      cy.get('[aria-label="Duration in minutes"]').clear().type('7');
      click('Worklogs');
      click('Worklogs');
      cy.get('[aria-label="Duration in minutes"]').should('have.value', '7');
      click('Review worklog');
      cy.contains('TEST-1 · 7 min').should('be.visible');
      cy.get('@send.all').should('have.length', 0);
      click('Log time in Jira');
      cy.wait('@send');
      cy.contains('Time logged in Jira.').should('be.visible');
      cy.get('[aria-label="Start timer"]').should('exist');
      cy.get('@send.all').should('have.length', 1);
    });
  }
});

it('keeps a timer review available when the real connection cannot read worklogs', () => {
  cy.viewport(390, 860);
  stubRpc();
  cy.intercept('POST', '/__rpc/worklogs.list', {
    statusCode: 401,
    body: { error: 'Worklog access denied' },
  });
  cy.intercept('POST', '/__rpc/worklogs.add', () => {
    throw Error('Local review must never submit');
  });
  mount(<Harness />);
  cy.get('[aria-label^="Open details for TEST-1:"]').click();
  cy.get('[aria-label="Worklogs"]').click();
  cy.contains('Worklog history unavailable').should('be.visible');
  cy.get('[aria-label="Worklog error details"]')
    .should('have.attr', 'aria-expanded', 'false')
    .click()
    .should('have.attr', 'aria-expanded', 'true')
    .click();
  for (const label of ['Start timer', 'Stop and review'])
    cy.get('[aria-label="' + label + '"]').click();
  cy.get('[aria-label="Duration in minutes"]').clear().type('12');
  cy.get('[aria-label="Review worklog"]').click();
  cy.contains('TEST-1 · 12 min').should('be.visible');
  cy.get('[aria-label="Log time in Jira"]').should('have.attr', 'aria-disabled', 'true');
  cy.get('[aria-label="Discard timer"]').click();
  cy.get('[aria-label="Confirm discard"]').click();
});
