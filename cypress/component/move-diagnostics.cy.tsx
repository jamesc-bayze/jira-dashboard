import { mount } from 'cypress/react';
import { Harness, stubRpc } from '../support/harness';

for (const transport of ['rest', 'mcp', 'twg'] as const) {
  describe(transport + ' move diagnostics', () => {
    beforeEach(() => {
      stubRpc();
    });
    it('refreshes transition evidence without submitting a move', () => {
      cy.viewport(transport === 'twg' ? 390 : 1280, 800);
      let reads = 0;
      cy.intercept('POST', '/__rpc/issue.moves', (req) => {
        reads++;
        req.reply({
          body:
            reads === 1
              ? []
              : ['Review', 'Accept'].map((name, i) => ({
                  name,
                  id: String(i + 1),
                  statusId: '2',
                  column: 'Validation',
                  development: false,
                  required: ['Reason'],
                  fields: [
                    {
                      name: 'Reason',
                      id: 'reason',
                      kind: 'unsupported',
                      required: true,
                      choices: [],
                    },
                  ],
                })),
        });
      });
      mount(<Harness transport={transport} twgWrites mcpWrites />);
      cy.get('[aria-label^="Open details for TEST-1:"]').first().click();
      cy.contains('[role="button"]', "Why can't I move this issue?").click();
      cy.contains('Jira advertised no transition').should('be.visible');
      cy.contains('[role="button"]', 'Refresh transitions').click();
      cy.contains('Advertised transitions · 2').should('be.visible');
      cy.contains('Review → Validation · Reason (complete in Jira)').should('be.visible');
    });
    if (transport !== 'rest')
      it('explains disabled writes without discovering or submitting a move', () => {
        mount(<Harness transport={transport} />);
        cy.get('[aria-label^="Open details for TEST-1:"]').first().click();
        cy.contains('[role="button"]', "Why can't I move this issue?").click();
        cy.contains('Jira changes are disabled').should('be.visible');
      });
  });
}
