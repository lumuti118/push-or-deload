const h=require('../../lib/handlers');module.exports=(q,s)=>h.callback(q,s,new URL(q.url,'http://x'));
