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
