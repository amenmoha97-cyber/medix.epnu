// Run with: node --test tests/academic-scope.test.js
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.join(__dirname,'..');
const source = fs.readFileSync(path.join(root,'medix-academic-years.js'),'utf8');
function page(year, term) {
  const context = {URL, location:{href:'https://example.test/index.html?year='+year+'&term='+term},
    document:{addEventListener(){}}, window:{}};
  vm.runInNewContext(source,context);
  return context.window;
}
test('B3 in Year 3 has independent term identities and storage paths', () => {
  const spring=page(3,2), autumn=page(3,1);
  assert.equal(autumn.medixBlocks.find(b=>b.block_code==='B3').title,'Digestive System');
  assert.equal(spring.medixBlocks.find(b=>b.block_code==='B3').title,'Anesthesiology & Critical Care');
  assert.notEqual(autumn.medixScopedPath('B3'),spring.medixScopedPath('B3'));
  assert.notEqual(page(1,1).medixScopedPath('B3'),autumn.medixScopedPath('B3'));
});
test('selectors and queries use both dimensions and fail closed for editor assignments', () => {
  const profile={assigned_scopes:[{academic_year:3,academic_term:1,block_code:'B3'}]};
  assert.equal(page(3,1).medixEditorBlocks(profile).length,1);
  assert.equal(page(3,2).medixEditorBlocks(profile).length,0);
  assert.equal(page(1,1).medixEditorBlocks(profile).length,0);
  assert.equal(page(3,1).medixEditorBlocks({assigned_blocks:['B3']}).length,0);
  const conditions=[];
  const query={eq(key,value){conditions.push([key,value]);return this;}};
  page(3,2).medixScopeQuery(query);
  assert.deepEqual(conditions,[['academic_year',3],['academic_term',2]]);
});
test('the current Year 2 B2 keeps its calendar identity and summaries are retained', () => {
  const current=page(2,1);
  assert.ok(current.medixBlockCodes.includes('B2'));
  for(const file of ['index.html','admin.html','editor.html']){
    const html=fs.readFileSync(path.join(root,file),'utf8');
    assert.match(html,/Prelab Summary/);
    assert.match(html,/medixScopeQuery\(supabaseClient\.from\('nova_content_files'\)\.select/);
  }
});
