const fs=require('fs'),read=p=>fs.readFileSync(p,'utf8').replace(/^\uFEFF/,'')
const pages={chat:read('chat.html').replace('let last=null','let last=0').replace('if(last!==null&&r.id>last)','if(r.id>last)').replace('const rows=await api(\'/avisos\')',"const rows=(await api('/avisos')).slice(-4)").replace('Simulador local','Demo'),agenda:read('index.html').replace("el('csv').href='/csv?day='+a.day","el('csv').download='IlCalcio-'+a.day+'.csv';el('csv').href=parent.csv(a.day)"),people:read('clientes.html'),fixed:read('admin.html')}
const render=[]
for(const [key,source] of Object.entries(pages)){
 let [markup,code]=source.split('<script>')
 markup=markup.slice(markup.indexOf('<style>')).replace(/\bbody\{/g,'.screen{')
 code=code.split('</script>')[0]
 function handlers(text){
  return text.replace(/onclick="mode='(\w+)';draw\(\)"/g, 'onclick="window.ui.setMode(\'$1\')"')
   .replace(/(on(?:click|change|submit)=")(today|switchUser|chat|action|book|\$)\(/g,'$1window.ui.$2(')
 }
 pages[key]=handlers(markup)
 const expose=key==='agenda'?'return {today,switchUser,chat,action,book,setMode:v=>{mode=v;draw()}}':key==='fixed'?'return {$}':'return {}'
 render.push(key+':function(document,fetch,setInterval,parent){\n'+handlers(code)+'\n'+expose+'\n}')
}
const file=read('demo/base.html').replace('let turns=[]',()=>read('daily.cjs').split('if(typeof module')[0]+'\nlet turns=[]').replace('PAGES_HERE',()=>JSON.stringify(pages).replaceAll('<','\\u003c')).replace('RENDER_HERE',()=>'{'+render.join(',')+'}')
new Function(file.slice(file.indexOf('<script>')+8,file.lastIndexOf('</script>')))
fs.writeFileSync('entregas/Il-Calcio-Demo-v3.html',file)
