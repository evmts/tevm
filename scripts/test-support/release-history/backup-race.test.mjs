import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { Worker } from 'node:worker_threads'

test('266283a08dc6eeb6a69919254a6f49e87e780c57: forced simultaneous backup creation has exactly one owner and never overwrites original bytes', {
	timeout: 25000,
}, async () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), 'release-backup-race-'))),
		file = join(root, 'package.json'),
		backup = join(root, 'backup.json'),
		original = ' {"name":"fixture","version":"1.0.0"}\r\n',
		workers = []
	const count = 4,
		barrier = new SharedArrayBuffer(4)
	writeFileSync(file, original)
	try {
		const results = await Promise.all(
			Array.from(
				{ length: count },
				(_, index) =>
					new Promise((resolve, reject) => {
						const worker = new Worker(
							`
    const {workerData,parentPort}=require('node:worker_threads');
    (async()=>{
      await import(workerData.loader);
      const fs=require('node:fs'),actual=fs.existsSync,flag=new Int32Array(workerData.barrier);
      fs.existsSync=function(path){
        const found=actual(path);
        if(path===workerData.backup&&!found){
          Atomics.add(flag,0,1);Atomics.notify(flag,0);
          while(Atomics.load(flag,0)<workerData.count){const value=Atomics.load(flag,0);if(value<workerData.count && Atomics.wait(flag,0,value,10000)==="timed-out")throw Error("backup race barrier timed out")}
        }
        return found;
      };
      require('node:module').syncBuiltinESMExports();
      const {applyPublishPrep}=await import(workerData.production);
      try {applyPublishPrep([{path:workerData.file,nextContent:'winner-'+workerData.index}],workerData.backup);parentPort.postMessage({ok:true,index:workerData.index})}
      catch(error){parentPort.postMessage({ok:false,message:error.message})}
    })().catch(e=>{throw e});
   `,
							{
								eval: true,
								env: { HOME: root, PATH: '' },
								workerData: {
									count,
									barrier,
									index,
									file,
									backup,
									loader: pathToFileURL(join(import.meta.dirname, 'no-typescript.mjs')).href,
									production: new URL('../../prepare-changeset-publish.mjs', import.meta.url).href,
								},
							},
						)
						workers.push(worker)
						let result
						worker.on('message', (value) => {
							result = value
						})
						worker.once('error', reject)
						worker.once('exit', (code) =>
							code === 0 && result ? resolve(result) : reject(new Error(`fixture worker exit ${code}`)),
						)
					}),
			),
		)
		assert.equal(Atomics.load(new Int32Array(barrier), 0), count)
		const winners = results.filter((x) => x.ok),
			losers = results.filter((x) => !x.ok)
		assert.equal(winners.length, 1)
		assert.equal(losers.length, 3)
		assert.ok(losers.every((x) => /Backup file already exists/.test(x.message)))
		assert.equal(JSON.parse(readFileSync(backup)).files[file], original)
		assert.equal(readFileSync(file, 'utf8'), `winner-${winners[0].index}`)
		assert.deepEqual(readdirSync(root).sort(), ['backup.json', 'package.json'])
	} finally {
		await Promise.all(workers.map((w) => w.terminate()))
		rmSync(root, { recursive: true, force: true })
	}
})
