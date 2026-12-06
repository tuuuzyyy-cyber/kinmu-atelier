export function createRosterWorker(engine: 'legacy' | 'optimizer' = 'legacy') {
 const script = engine === 'optimizer' ? '/optimizer/worker.mjs?v=3' : '/engine.js?v=84';
 return new Worker(new URL(script.slice(1), document.baseURI), {type:'module'});
}
