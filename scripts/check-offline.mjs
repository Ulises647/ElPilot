// Read-only verification of all inputs before running setup.mjs.
import {createHash} from 'node:crypto'
import {createReadStream} from 'node:fs'
import {stat} from 'node:fs/promises'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {modelHashes,readerPackages} from './asset-manifest.mjs'

export const offlineAssets=[
 ...Object.entries(modelHashes).map(([name,digest])=>({file:name+'.task',algorithm:'sha256',digest})),
 ...readerPackages.map(({name,version,sha512})=>({file:name+'-'+version+'.tgz',algorithm:'sha512',digest:sha512}))
]

export async function checkOffline(directory,assets=offlineAssets){
 const results=[]
 for(const {file,algorithm,digest} of assets){
  const path=join(directory,file)
  let status
  try{
   if(!(await stat(path)).isFile())status='unreadable'
   else{
    const hash=createHash(algorithm)
    for await(const chunk of createReadStream(path))hash.update(chunk)
    status=hash.digest('hex')===digest?'valid':'mismatched'
   }
  }catch(error){status=error.code==='ENOENT'?'missing':'unreadable'}
  results.push({file,status})
 }
 return results
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const args=process.argv.slice(2),json=args.includes('--json'),paths=args.filter(x=>x!=='--json')
 if(paths.length!==1){
  console.error('Usage: node scripts/check-offline.mjs [--json] <offline directory>')
  process.exitCode=2
 }else{
  const results=await checkOffline(paths[0])
  if(json)console.log(JSON.stringify(results,null,2))
  else for(const {file,status} of results)console.log(file+': '+status)
  if(results.some(({status})=>status!=='valid'))process.exitCode=1
 }
}
