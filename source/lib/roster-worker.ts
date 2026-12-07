export function createRosterWorker(engine: 'legacy' | 'optimizer' = 'legacy') {
 const script = engine === 'optimizer' ? '/optimizer/worker.mjs?v=4' : '/engine.js?v=85';
 return new Worker(new URL(script.slice(1), document.baseURI), {type:'module'});
}
