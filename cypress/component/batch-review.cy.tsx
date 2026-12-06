import {mount} from 'cypress/react';
import {board,Harness,issue,stubRpc} from '../support/harness';
const control=(label:string)=>cy.get('[aria-label="'+label+'"]');
const checkbox=(key:string)=>cy.get('[role="checkbox"][aria-label^="'+key+' "]');

for(const transport of ['rest','mcp','twg'] as const){
 it(transport+' reviews only visible editable issues and rechecks before confirming',()=>{
  cy.viewport(transport==='mcp'?390:1280,844);stubRpc();
  let label='alpha';
  cy.intercept('POST','/__rpc/fields.read',req=>{
   expect(req.body.key).to.equal('TEST-1');
   req.reply({fields:[{id:'labels',value:label,display:label,review:label,choices:[],required:false}]});
  }).as('read');
  mount(<Harness transport={transport} twgWrites mcpWrites preview/>);
  control('Bulk actions').click();cy.get('[data-testid="popover-Bulk actions"]').should('not.exist');checkbox('TEST-1').focus();cy.realPress(transport==='mcp'?'Enter':'Space');
  checkbox('TEST-1').should('have.attr','aria-checked','true');checkbox('TEST-2').click();
  control('Search issues').type('TEST-1');control('Filters (1)').should('contain.text','1');control('Bulk actions').click();cy.contains('1 outside current results').should('be.visible');
  control('Label to add').type('qa');control('Preview changes').click();
  cy.contains('Hidden by current filters.').should('be.visible');cy.contains('alpha → alpha qa').should('be.visible');
  cy.then(()=>{label='beta';});control('Confirm review (1)').click();cy.contains('The preview changed.',{matchCase:false}).should('be.visible');
  cy.contains('beta → beta qa').should('be.visible');control('Confirm review (1)').click();
  cy.contains('Review confirmed for 1 issue.').should('be.visible');cy.get('@read.all').should('have.length',3);
 });
}
it('excludes required fields and unavailable transitions in a mixed workflow',()=>{
 cy.viewport(1280,844);stubRpc();
 cy.intercept('POST','/__rpc/board.read',{...board,issues:[...board.issues,issue('TEST-3')]});
 cy.intercept('POST','/__rpc/issue.transitions.preview',req=>req.reply({sourceStatusId:'1',options:req.body.key==='TEST-3'?[]:[
  {column:'DONE',id:'5',statusId:'3',name:'Resolve',statusName:'Done',review:'r',fields:[],required:req.body.key==='TEST-2'?['Resolution']:[]}
 ]}));
 mount(<Harness preview/>);control('Bulk actions').click();cy.get('[data-testid="popover-Bulk actions"]').should('not.exist');
 for(const key of ['TEST-1','TEST-2','TEST-3'])checkbox(key).click();
 control('Bulk actions').click();
 cy.get('[role="tab"][aria-label="Add label"]').should('have.attr','aria-selected','true');
 control('Add label').focus();cy.realPress('ArrowRight');
 control('Move to column').should('have.focus').and('have.attr','aria-selected','true');
 cy.get('[aria-label^="Destination column:"]').click();control('DONE').click();control('Preview changes').click();
 cy.contains('Required: Resolution').should('be.visible');cy.contains('No available transition').should('be.visible');
 control('Confirm review (1)').click();cy.contains('Review confirmed for 1 issue.').should('be.visible');
});
it('limits selection to 20 and excludes a removed issue after refresh',()=>{
 cy.viewport(1280,844);stubRpc();let issues=Array.from({length:21},(_,i)=>issue('TEST-'+(i+1)));
 cy.intercept('POST','/__rpc/board.read',req=>req.reply({...board,issues})).as('board');
 mount(<Harness/>);control('Bulk actions').click();cy.get('[data-testid="popover-Bulk actions"]').should('not.exist');
 for(let i=1;i<=20;i++)checkbox('TEST-'+i).scrollIntoView().click();
 checkbox('TEST-21').should('have.attr','aria-disabled','true');cy.then(()=>{issues=issues.slice(1);});
 control('Refresh').click();control('Bulk actions').click();cy.contains('1 outside current results').should('be.visible');
 control('Clear selection').click();checkbox('TEST-2').should('have.attr','aria-checked','false');control('Bulk actions').click();cy.get('[data-testid="popover-Bulk actions"]').should('not.exist');
 cy.get('[role="checkbox"]').should('not.exist');
});
