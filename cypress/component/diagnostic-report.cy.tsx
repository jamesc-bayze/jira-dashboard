import { mount } from 'cypress/react';
import { ConnectionCheckResult } from '../../client/connection-check';
import type { SettingsTheme } from '../../client/settings-ui';

const theme = {
  colors: {
    accent: '#8ab4ff',
    foreground: '#f4f4f6',
    foregroundMuted: '#bfc3ce',
    surface2: '#383d49',
    border: '#484f5e',
    statusSuccess: '#83c69b',
    statusDanger: '#ef877b',
    statusWarning: '#e5b667',
  },
} as SettingsTheme;
for (const width of [390, 850, 1000]) {
  it('groups connection checks and unknown permissions at ' + width + 'px', () => {
    cy.viewport(width, 800);
    mount(
      <ConnectionCheckResult
        theme={theme}
        result={{
          ok: true,
          steps: [
            'Board URL',
            'Secret file',
            'Jira site',
            'Authentication',
            'Board access',
            'Sprint access',
            'Sprint issues',
            'Workspace issue search',
          ].map((label) => ({ label, state: 'passed', message: 'Verified' })),
        }}
      />,
    );
    cy.contains('Read connection verified').should('be.visible');
    cy.contains('Verified').should('exist');
    cy.screenshot('dev36-results-tabs-' + width, { overwrite: true });
    cy.contains('[role=tab]', 'Diagnostic report')
      .click()
      .should('have.attr', 'aria-selected', 'true');
    cy.contains('Read connection verified').should('not.exist');
    cy.contains('8 of 8 passed').should('be.visible');
    cy.contains('Jira actions').should('be.visible');
    cy.contains('Upload attachment').should('be.visible');
    cy.contains('Issue permission not checked').should('be.visible');
    cy.get('[data-testid="diagnostic-check"]').should((cells) => {
      const boxes = Array.from(cells, (cell) => cell.getBoundingClientRect());
      const columns = width === 390 ? 1 : width === 850 ? 3 : 4;
      boxes.forEach((box, index) => {
        expect(box.left).to.be.closeTo(boxes[index % columns].left, 1);
        expect(box.width).to.be.closeTo(boxes[0].width, 1);
      });
      expect(boxes[columns].top).to.be.greaterThan(boxes[0].top);
      expect(boxes[columns - 1].top).to.equal(boxes[0].top);
    });
    cy.document().then((doc) => expect(doc.documentElement.scrollWidth).to.be.at.most(width));
    cy.screenshot('dev36-report-' + width, { overwrite: true });
    cy.contains('[role=tab]', 'Connection results').click();
    cy.contains('Jira actions').should('not.exist');
  });
}
