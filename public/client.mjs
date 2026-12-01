const base=__API_URL__;
export class ApiError extends Error {
  constructor(message,status) {super(message);this.status=status;}
}
export async function api(path,{method='GET',data,token,keepalive=false,raw=false} = {}) {
  const headers={};
  if(data!==undefined) headers['Content-Type']='application/json';
  if(token) headers.Authorization='Bearer '+token;
  const abort=new AbortController();
  const timeout=setTimeout(()=>abort.abort(),14000);
  try {
    const response=await fetch(base+'/api'+path,{method,headers,body:data===undefined?undefined:JSON.stringify(data),keepalive,signal:abort.signal});
    if(!response.ok) {
      const error=await response.json().catch(()=>null);
      throw new ApiError(error?.error||'服务请求失败，请稍后重试',response.status);
    }
    return raw?await response.blob():await response.json();
  } catch(error) {
    if(error instanceof ApiError) throw error;
    throw new ApiError('网络连接中断，请稍后重试',0);
  } finally {clearTimeout(timeout);}
}
export const $=id=>document.getElementById(id);
export const fmt=value=>typeof value==='number'?(value/100).toFixed(2):'—';
export const timeText=value=>typeof value==='number'?fmt(value)+' 秒':'—';
export function row(tbody,values,className='') {
  const tr=tbody.insertRow();
  tr.className=className;
  for(const value of values) {
    const td=tr.insertCell();
    if(value instanceof Node) td.append(value);
    else td.textContent=value;
  }
  return tr;
}

