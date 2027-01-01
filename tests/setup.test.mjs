import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,copyFile,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'

async function setupFixture(t){
 const dir=await mkdtemp(join(tmpdir(),'handestro setup '))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 await mkdir(join(dir,'scripts'))
 await mkdir(join(dir,'web','readers'),{recursive:true})
 const setup=join(dir,'scripts','setup.mjs')
 await copyFile(new URL('../scripts/setup.mjs',import.meta.url),setup)
 for(const [file,name] of [['web/readers/install.mjs','readers'],['scripts/models.mjs','models']]){
  await writeFile(join(dir,file),`console.log(JSON.stringify({installer:${JSON.stringify(name)},args:process.argv.slice(2)}))\n`)
 }
 return (...args)=>spawnSync(process.execPath,[setup,...args],{cwd:dir,encoding:'utf8'})
}

test('setup forwards online and offline arguments unchanged to both installers',async t=>{
 const run=await setupFixture(t)
 for(const args of [[],['offline assets with spaces']]){
  const result=run(...args)
  assert.equal(result.status,0,result.stderr)
  assert.equal(result.stderr,'')
  assert.deepEqual(result.stdout.trim().split(/\r?\n/).map(JSON.parse),[
   {installer:'readers',args},
   {installer:'models',args}
  ])
 }
})

test('setup rejects an explicitly empty offline directory before either installer starts',async t=>{
 const run=await setupFixture(t)
 const result=run('')
 assert.equal(result.status,2)
 assert.equal(result.stdout,'')
 assert.match(result.stderr,/Usage: node scripts\/setup\.mjs/)
})

test('setup rejects extra arguments before either installer starts',async t=>{
 const run=await setupFixture(t)
 const result=run('offline assets','extra')
 assert.equal(result.status,2)
 assert.equal(result.stdout,'')
 assert.match(result.stderr,/Usage: node scripts\/setup\.mjs/)
})
