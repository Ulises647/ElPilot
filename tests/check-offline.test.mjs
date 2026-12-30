import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdtemp,mkdir,writeFile,rm,readdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {checkOffline,offlineAssets} from '../scripts/check-offline.mjs'

test('offline preflight verifies all inputs and reports multiple failures without writes',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'elpilot offline '))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 const assets=offlineAssets.map(({file,algorithm})=>({
  file,algorithm,digest:createHash(algorithm).update(file).digest('hex')
 }))
 for(const {file} of assets)await writeFile(join(dir,file),file)
 assert.deepEqual(await checkOffline(dir,assets),assets.map(({file})=>({file,status:'valid'})))
 await rm(join(dir,assets[1].file))
 await writeFile(join(dir,assets[2].file),'wrong checksum')
 await rm(join(dir,assets[3].file))
 await mkdir(join(dir,assets[3].file))
 const before=(await readdir(dir)).sort()
 assert.deepEqual((await checkOffline(dir,assets)).map(x=>x.status),['valid','missing','mismatched','unreadable'])
 assert.deepEqual((await readdir(dir)).sort(),before)
 const run=spawnSync(process.execPath,['scripts/check-offline.mjs',dir],{encoding:'utf8'})
 assert.equal(run.status,1)
 assert.equal(run.stdout.trim().split('\n').length,4)
 const usage=spawnSync(process.execPath,['scripts/check-offline.mjs'],{encoding:'utf8'})
 assert.equal(usage.status,2)
})

test('--json reports filenames and statuses in manifest order and leaves text mode alone',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'handestro offline json '))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 const files=offlineAssets.map(({file})=>file)
 await writeFile(join(dir,files[0]),'wrong checksum')
 await mkdir(join(dir,files[3]))
 const statuses=['mismatched','missing','missing','unreadable']
 const check=(...args)=>spawnSync(process.execPath,['scripts/check-offline.mjs',...args],{encoding:'utf8'})
 const text=check(dir)
 assert.equal(text.status,1)
 assert.equal(text.stdout,files.map((file,i)=>file+': '+statuses[i]+'\n').join(''))
 for(const args of [['--json',dir],[dir,'--json']]){
  const run=check(...args)
  assert.equal(run.status,1)
  assert.deepEqual(JSON.parse(run.stdout),files.map((file,i)=>({file,status:statuses[i]})))
  assert.ok(!run.stdout.includes(dir)&&!run.stdout.includes('wrong checksum'))
 }
 for(const args of [['--json'],['--json',dir,dir],['--unknown',dir]]){
  const run=check(...args)
  assert.equal(run.status,2)
  assert.equal(run.stdout,'')
 }
})
