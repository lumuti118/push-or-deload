const h=require('../lib/handlers');module.exports=(q,s)=>h.demoHandler(q,s,new URL(q.url,'http://x'));
