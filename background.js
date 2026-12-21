const api = globalThis.browser ?? globalThis.chrome;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
let activeRun = false;

api.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== "RUN_ACCOUNTS") return;
  if (activeRun) { sendResponse({ ok:false, error:"이미 실행 중입니다." }); return; }
  activeRun = true;
  runAccounts(message.accounts).then(sendResponse).catch(error => sendResponse({ok:false,error:error.message})).finally(() => { activeRun=false; });
  return true;
});

async function runAccounts(accounts) {
  const results=[];
  for (const account of accounts) {
    let tabId=null;
    try {
      const tab=await api.tabs.create({url:"https://pixai.art/ko/login",active:true});
      tabId=tab.id;
      const result=await waitForAccount(tabId,account,480000);
      results.push({email:account.email,...result});
      await api.tabs.remove(tabId).catch(()=>{});
      tabId=null;
    } catch(error) {
      results.push({email:account.email,ok:false,message:error.message});
      // Stop after the first failure and keep the tab open for inspection.
      break;
    } finally {
      // Failed tabs intentionally remain open for diagnosis.
    }
    await sleep(1500);
  }
  return {ok:true,results};
}

function waitForAccount(tabId,account,timeout) {
  return new Promise((resolve,reject)=>{
    let done=false;
    const timer=setTimeout(()=>finish(new Error("처리 시간 초과")),timeout);
    const onMessage=(message,sender)=>{
      if(sender.tab?.id!==tabId || done) return;
      if(message?.type==="CLAIM_RESULT") finish(null,message.result);
      if(message?.type==="CLAIM_ERROR") finish(new Error(message.error||"처리 실패"));
    };
    const onUpdated=(id,info)=>{
      if(id!==tabId || info.status!=="complete" || done) return;
      setTimeout(()=>{if(!done) api.tabs.sendMessage(tabId,{type:"START_CLAIM",account}).catch(()=>{});},500);
    };
    function finish(error,result) {
      if(done) return;
      done=true; clearTimeout(timer);
      api.runtime.onMessage.removeListener(onMessage);
      api.tabs.onUpdated.removeListener(onUpdated);
      error?reject(error):resolve(result);
    }
    api.runtime.onMessage.addListener(onMessage);
    api.tabs.onUpdated.addListener(onUpdated);
    api.tabs.get(tabId).then(tab=>{
      if(tab.status==="complete") api.tabs.sendMessage(tabId,{type:"START_CLAIM",account}).catch(()=>{});
    }).catch(finish);
  });
}