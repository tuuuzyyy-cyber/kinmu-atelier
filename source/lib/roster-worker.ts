export function createRosterWorker(engine: 'legacy' | 'optimizer' = 'legacy') {
 const script = engine === 'optimizer' ? '/optimizer/worker.mjs?v=10' : '/engine.js?v=88';
 return new Worker(new URL(script.slice(1), document.baseURI), {type:'module'});
}
