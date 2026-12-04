import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

test('ordered location slots collapse to distinct cargo work across swaps, repeated sites and definitions', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stam-order-combinations-'));
  t.after(() => fs.rmSync(root, {recursive:true, force:true}));
  function write(file, data) {
    const dest = path.join(root, file);
    fs.mkdirSync(path.dirname(dest), {recursive:true});
    fs.writeFileSync(dest, JSON.stringify(data));
  }
  const tag = (id, children = []) => ({_RecordId_:id, children});
  write('types/TagDatabase.json', {_RecordValue_:{tags:[tag('station',[tag('child')]), tag('depot')]}});
  for (const [name,id] of [['A','station'], ['B','station'], ['C','child'], ['D','depot']]) {
    write('loc/'+name+'.json', {_RecordName_:name, _RecordId_:name, _RecordValue_:{_Type_:'MissionLocationTemplate',
      locationData:{generalTags:{tags:[tag(id)]}}}});
  }
  const templates = ['unrestricted','different-pickups'];
  const defs = templates.map(id => ({id, name:id, generator:'ContractGenerator.g', template:'ContractTemplate.'+id,
    section:'contracts', flags:[], type:'hauling', orders:[
      {pickup:'p1', delivery:'d', cargo:'Carbon', minimum:1, maximum:2, unit:'SCU'},
      {pickup:'p2', delivery:'d', cargo:'Carbon', fixedScu:2}]}));
  for (const d of defs) {
    const role = (name, id) => ({missionVariableName:name, _Pointer_:'ptr:'+name, value:{_Type_:'MissionPropertyValue_Location',
      matchConditions:[{_Type_:'DataSetMatchCondition_TagSearch',tagType:'General',tagSearch:[{positiveTags:[tag(id)],negativeTags:[]}]}]}});
    const props = [role('p1','station'),role('p2','station'),role('d','depot')];
    if (d.id === 'different-pickups') props[1].value.matchConditions.push({_Type_:'DataSetMatchCondition_ExcludeProperty',excludedProperty:'_PointsTo_:ptr:p1'});
    write('types/ContractTemplate/'+d.template+'.json', {_RecordValue_:{contractProperties:props}});
  }
  write('types/ContractGenerator/ContractGenerator.g.json', {_RecordValue_:{generators:[{contracts:templates.map(id => ({id}))}]}});
  write('evidence.json', {scope:{build:'1'}, receipts:templates.map(definition => ({definition})), definitions:defs});
  fs.mkdirSync(path.join(root,'output'));
  fs.writeFileSync(path.join(root,'output/availability-candidates.tsv'), ['definition_id',...templates].join('\n'));
  const script = fileURLToPath(new URL('../scripts/audit-live-combinations.mjs',import.meta.url));
  execFileSync(process.execPath, [script, ...['evidence.json','types','loc','output'].map(p=>path.join(root,p))]);
  const report = JSON.parse(fs.readFileSync(path.join(root,'output/accepted-client-rules.json')));
  assert.deepEqual(report.distinctWorkloadsAcrossAcceptedDefinitions, {direct:'7',withAncestorTags:'15'});
  const excluded = report.definitions.find(d=>d.definition==='different-pickups');
  assert.equal(excluded.labelledTuples,'4');
  assert.equal(excluded.directWorkloads,'3');
  assert.equal(excluded.ancestorWorkloads,'9');
});
