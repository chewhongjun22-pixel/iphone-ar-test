// A stable, dependency-free entry point can recover even when a module in
// the graph cannot load. Reload keeps the full town link or room invitation.
(async ({entry,modules})=>{
  const screen=document.getElementById('loading');
  const retry=screen.querySelector('button');
  const message=screen.querySelector('b');
  const spinner=screen.querySelector('.loader');
  retry.onclick=async()=>{
    retry.hidden=true;spinner.hidden=false;
    message.textContent='Refreshing the city…';
    // WebKit can remember a failed module preload through a regular
    // reload. Revalidate only on an explicit retry, never on normal boot.
    const base=new URL(entry,location.href);
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),10000);
    try{
      await Promise.allSettled((modules||'').split(' ').filter(Boolean).map(async name=>{
        const file=await fetch(new URL(name,base),{cache:'reload',signal:controller.signal});
        if(file.ok)await file.arrayBuffer();
      }));
    }finally{
      clearTimeout(timeout);
      location.reload();
    }
  };
  const slow=setTimeout(()=>{
    if(document.documentElement.dataset.ready)return;
    message.textContent='The city is taking longer than usual.';
    retry.hidden=false;
  },18000);
  try{
    await import(entry);
  }catch(error){
    console.error('Unable to load the Sims editor.',error);
    spinner.hidden=true;
    message.textContent='Some city files could not load. Check your connection and try again.';
    retry.textContent='Try again';
    retry.hidden=false;
  }finally{clearTimeout(slow)}
})(document.currentScript.dataset);
