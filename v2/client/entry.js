if (location.protocol==='http:' && !['localhost','127.0.0.1','[::1]'].includes(location.hostname)){
  location.replace('https://'+location.host+location.pathname+location.search+location.hash)
} else {
  const home=location.pathname==='/'&&!window.MsgSyncHost&&!window.chrome?.webview
  if(!home){
    document.getElementById('home')?.remove()
    document.getElementById('downloads')?.remove()
    document.getElementById('cover-style')?.remove()
    document.getElementById('app').hidden=false
    const css=document.createElement('link')
    css.rel='stylesheet'
    css.href='/app.css'
    document.head.append(css)
  }
  const script=document.createElement('script')
  script.src=home?'/home.js':'/app.js'
  document.body.append(script)
}
