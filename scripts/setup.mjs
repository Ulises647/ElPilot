// Usage: node scripts/setup.mjs [directory-containing-offline-assets]
const args=process.argv.slice(2)
if(args.length>1||args[0]===''){
 console.error('Usage: node scripts/setup.mjs [directory-containing-offline-assets]')
 process.exitCode=2
}else{
 await import('../web/readers/install.mjs')
 await import('./models.mjs')
}
