import { collections } from '../server/cloudbase-store.mjs';

const compare=(a,b)=>a===b?0:a<b?-1:1;
const operator=(matches)=>({matches});

/** Models document reads, queries, atomic commit and rollback at the SDK boundary. */
export function memoryCloudBase() {
  let documents=new Map(Object.values(collections).map(name=>[name,new Map()]));
  let tail=Promise.resolve();
  const client=database=>({
    collection(name) {
      function query(match={},sort=[],offset=0,limit=Infinity,fields=null) {
        const items=()=>[...database().get(name).values()].filter(item=>Object.entries(match).every(
          ([field,value])=>value?.matches?value.matches(item[field]):item[field]===value)).sort((a,b)=>{
          for(const [field,direction] of sort) {
            const diff=compare(a[field],b[field]);
            if(diff)return direction==='asc'?diff:-diff;
          }
          return 0;
        });
        return {
          where:conditions=>query(conditions,sort,offset,limit,fields),
          orderBy:(field,direction)=>query(match,[...sort,[field,direction]],offset,limit,fields),
          skip:value=>query(match,sort,value,limit,fields),
          limit:value=>query(match,sort,offset,value,fields),
          field:value=>query(match,sort,offset,limit,value),
          async get() {
            const results=items().slice(offset,offset+limit);
            const data=fields?results.map(item=>Object.fromEntries(Object.entries(item).filter(
              ([field])=>field==='_id'||fields[field]))):results;
            return {data:structuredClone(data)};
          },
          async count(){return {total:items().length};},
          async remove(){for(const item of items())database().get(name).delete(item._id);return {};},
          doc(id) {
            const map=()=>database().get(name);
            return {
              async get(){const item=map().get(id);return {data:item?[structuredClone(item)]:[]};},
              async set(data){map().set(id,{...structuredClone(data),_id:id});return {};},
              async update(data) {
                if(!map().has(id))return {code:'DATABASE_DOCUMENT_NOT_EXIST'};
                Object.assign(map().get(id),structuredClone(data));return {};
              },
              async remove(){map().delete(id);return {};},
            };
          },
        };
      }
      return query();
    },
  });
  return {
    ...client(()=>documents),
    command:{
      lt:value=>operator(item=>item<value),
      gt:value=>operator(item=>item>value),
      in:values=>operator(item=>values.includes(item)),
    },
    RegExp:({regexp,options})=>operator(item=>new RegExp(regexp,options).test(item)),
    runTransaction(fn) {
      const current=tail.then(async()=>{
        const pending=structuredClone(documents);
        const result=await fn(client(()=>pending));
        documents=pending;
        return {result};
      });
      tail=current.catch(()=>{});
      return current;
    },
  };
}

