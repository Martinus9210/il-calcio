const test=require('node:test'),assert=require('node:assert/strict'),demo=require('./app.cjs')
test('Reserva, conflicto, roles, seña, repetición, saldo y cancelación',()=>{
 const {act,db}=demo(':memory:')
 const b={day:'2099-01-01',start:19,op:'book',role:'client'}
 const id=act(b).rows[0].id
 assert.throws(()=>act({...b,role:'staff'}),/ocupado/)
 const p={...b,id,op:'pay',amount:5000,before:0}
 assert.throws(()=>act(p))
 p.role='staff'
 const r=act(p).rows[0]
 assert.equal(r.total-r.paid,15000)
 assert.throws(()=>act(p))
 assert.throws(()=>act({...p,op:'cancel'}))
 assert.equal(act({...p,before:5000,amount:15000}).rows[0].paid,20000)
 const manual=act({...b,start:20,role:'staff'}).rows[1]
 assert.throws(()=>act({...b,id:manual.id,op:'cancel'}))
 assert.ok(act({...b,id:manual.id,role:'staff',op:'cancel'}).slots.includes(20))
 db.close()
})
test('Persistencia, tablero y CSV',()=>{
 const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm')
 const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'il-test-'))
 const file=path.join(dir,'demo.sqlite')
 let d=demo(file)
 const day='2099-02-01'
 const id=d.act({day,start:18,op:'book',role:'client'}).rows[0].id
 d.act({day,id,role:'staff',op:'pay',amount:5000,before:0})
 d.db.close()
 d=demo(file)
 const nodes={},document={getElementById:k=>nodes[k]??={}}
 const script=fs.readFileSync('index.html','utf8').split('<script>')[1].split('</script>')[0]
 vm.runInNewContext(script.slice(0,script.lastIndexOf('refresh();setInterval'))+'a=data;draw()',{document,data:d.state(day)})
 assert.match(nodes.stats.innerHTML,/5.000.*15.000/)
 d.server.emit('request',{headers:{host:'127.0.0.1:38752'},url:nodes.csv.href},{setHeader(){},end(s){assert.match(s,/20000;5000;15000/)}})
 d.db.close()
 fs.rmSync(dir,{recursive:true})
})
test('Dos clientes, mostrador y reprogramación con seña',()=>{
 const {act,db}=demo(':memory:')
 const b={op:'book',day:'2099-01-02',start:16,role:'staff',label:'José Pérez'}
 const r=act(b).rows[0]
 assert.equal(r.label,b.label)
 const c={...b,role:'client',profile:'lucas',start:17}
 const l=act(c).rows[1]
 assert.equal(l.label,'Lucas')
 assert.throws(()=>act({...c,profile:'cliente',op:'cancel',id:l.id}),/Sin acceso/)
 act({...b,op:'pay',id:r.id,amount:5000,before:0})
 const m={...b,op:'move',id:r.id,fromDay:b.day,fromStart:16,start:17}
 assert.throws(()=>act(m),/superpone/)
 const a=act({...m,start:18})
 assert.ok(a.slots.includes(16))
 assert.equal(a.rows[1].paid,5000)
 assert.equal(a.rows[1].label,b.label)
 db.close()
})
test('Conversación con confirmación y conflicto entre consulta y reserva',async()=>{
 const fs=require('node:fs'),vm=require('node:vm')
 const d=demo(':memory:'),nodes={},document={getElementById:k=>nodes[k]??={}}
 const script=fs.readFileSync('index.html','utf8').split('<script>')[1].split('</script>')[0]
 const ctx=vm.createContext({document,data:d.state(),fetch:async(url,opt)=>({json:()=>{
 try{return opt.body?d.act(JSON.parse(opt.body)):d.state(nodes.day.value)}catch(e){return {error:e.message}}
 }})})
 vm.runInContext(script.slice(0,script.lastIndexOf('refresh();setInterval'))+'a=data;draw()',ctx)
 async function send(s){nodes.text={value:s};vm.runInContext('chat()',ctx);await new Promise(setImmediate)}
 await send('¿Tenés cancha para mañana a las 21?')
 assert.match(nodes.reply.textContent,/Confirmás/)
 const day=nodes.day.value
 assert.equal(d.state(day).rows.length,0)
 d.act({op:'book',role:'client',profile:'lucas',day,start:21})
 await send('sí')
 assert.match(nodes.msg.textContent,/ocupado/)
 await send('22:00')
 await send('Sí')
 assert.deepEqual(d.state(day).rows.map(r=>r.label),['Lucas','Martín'])
 d.db.close()
})
test('Fijos: cancelar y volver a vender una fecha, mover otra con seña y mantener las demás',()=>{
 const d=demo(':memory:')
 const b={op:'book',day:'2099-01-05',start:20,role:'staff',label:'Equipo Norte',weeks:5}
 d.act(b)
 const original=d.fixed().reverse()
 assert.equal(original.length,5)
 const [first,second,third]=original
 assert.equal(second.day,'2099-01-12')
 d.act({role:'staff',op:'cancel',day:second.day,id:second.id,fromDay:second.day,fromStart:20})
 assert.ok(d.state(second.day).slots.includes(20))
 d.act({op:'book',role:'client',day:second.day,start:20})
 d.act({op:'pay',role:'staff',id:third.id,day:third.day,before:0,amount:5000})
 assert.throws(()=>d.act({op:'cancel',role:'staff',id:third.id,day:third.day}),/pago/)
 d.act({op:'move',role:'staff',id:third.id,fromDay:third.day,fromStart:20,day:'2099-01-20',start:19})
 const after=d.fixed().reverse()
 assert.equal(after[1].canceled,1)
 assert.equal(after[2].paid,5000)
 assert.equal(after[2].day,'2099-01-20')
 for(const i of [0,3,4])assert.deepEqual(after[i],original[i])
 assert.throws(()=>d.act({...b,day:'2098-12-29'}),/Conflicto/)
 assert.ok(d.state('2098-12-29').slots.includes(20))
 assert.equal(d.fixed().length,5)
 assert.throws(()=>d.act({...b,role:'client'}))
 d.db.close()
})
test('Botones: reservar sin texto, aviso y cobro total',async()=>{
 const d=demo(':memory:'),vm=require('node:vm')
 const code=require('node:fs').readFileSync('chat.html','utf8').split('<script>')[1].split('</script>')[0]
 function node(){return {children:[],append(x){this.children.push(x)},querySelectorAll(){return []},querySelector(k){return this[k]??=node()}}}
 const client=node(),staff=node()
 staff.select=null
 const root={client,staff}
 client.querySelector('select').value='cliente'
 const ctx=vm.createContext({document:{getElementById:k=>root[k],createElement:node},setInterval(){},fetch:async(url,b)=>({json:()=>{
 if(b.body)return d.act(JSON.parse(b.body))
 let data
 d.server.emit('request',{headers:{host:'127.0.0.1:38752'},url},{setHeader(){},end(s){data=JSON.parse(s)}})
 return data
 }})})
 vm.runInContext(code,ctx)
 async function click(root,label){
 const group=root.article.children.at(-1)
 const items=group.children[0].onclick?group.children:group.children[0].children.slice(1)
 assert.ok(items.length<=10)
 const button=items.find(n=>n.textContent.startsWith(label))
 assert.ok(button,label);await button.onclick()
 }
 for(const s of ['Reservar','Mañana','Más horarios','21:00','Sí, confirmar'])await click(client,s)
 assert.ok(staff.article.children.some(n=>n.textContent?.includes('Reserva · Martín')))
 const menu=staff.article.children.find(n=>n.children.some(b=>b.textContent==='Registrar pago'))
 await menu.children[2].onclick()
 for(const s of ['Mañana','21:00','Sí, confirmar'])await click(staff,s)
 assert.equal(d.db.prepare('select paid from agenda').get().paid,20000)
 d.db.close()
})
test('Historial por teléfono, origen de la baja, homónimos y cambios',()=>{
 const d=demo(':memory:')
 const b={op:'book',role:'client',day:'2099-03-01',start:16}
 const id=d.act(b).rows[0].id
 d.act({...b,op:'cancel',id})
 const manual={...b,role:'staff',start:17,label:'Martín',phone:'+1 (202) 555-0101',weeks:3}
 const fixed=d.act(manual).rows.find(r=>r.start===17)
 d.act({op:'cancel',id:fixed.id,day:b.day,role:'staff'})
 d.act({...manual,phone:'+12025550103',start:18,weeks:undefined})
 const next=d.fixed().find(r=>r.day==='2099-03-08')
 d.act({op:'move',role:'staff',id:next.id,fromDay:next.day,day:next.day,fromStart:17,start:19})
 for(const start of [20,21])d.act({...manual,phone:'',weeks:undefined,start})
 const all=d.clients(),g=all.find(g=>g.phone==='+12025550101')
 assert.deepEqual([g.total,g.canceled,g.byClient],[4,2,1])
 assert.equal(all.filter(g=>!g.phone).length,2)
 assert.equal(all.find(g=>g.phone==='+12025550103').total,1)
 assert.equal(g.history.find(r=>r.id===next.id).start,19)
 assert.throws(()=>d.act({...manual,phone:'abc',start:22}),/teléfono/)
 d.db.close()
})

test('Encargado: clientes, búsqueda y vinculación de turnos manuales',async()=>{
 const d=demo(':memory:'),vm=require('node:vm')
 const code=require('node:fs').readFileSync('chat.html','utf8').split('<script>')[1].split('</script>')[0]
 function node(){return {style:{},focus(){},children:[],append(x){this.children.push(x)},querySelectorAll(){return []},querySelector(k){return this[k]??=node()}}}
 const client=node(),staff=node()
 staff.select=null
 const root={client,staff}
 client.querySelector('select').value='cliente'
 const ctx=vm.createContext({document:{getElementById:k=>root[k],createElement:node},setInterval(){},fetch:async(url,b)=>({json:()=>{
 if(b.body)return d.act(JSON.parse(b.body))
 let data
 d.server.emit('request',{headers:{host:'127.0.0.1:38752'},url},{setHeader(){},end(s){data=JSON.parse(s)}})
 return data
 }})})
 vm.runInContext(code,ctx)
 async function click(root,label){
 const group=root.article.children.findLast(n=>n.children.some(k=>k.onclick||k.children?.some(c=>c.onclick)))
 const items=group.children[0].onclick?group.children:group.children[0].children.slice(1)
 assert.ok(items.length<=10)
 const button=items.find(n=>n.textContent.startsWith(label))
 assert.ok(button,label);await button.onclick()
 }
 async function type(s){
  staff.form.querySelector('input').value=s
  await staff.form.onsubmit({preventDefault(){}})
 }
 async function steps(...names){for(const name of names)await click(staff,name)}
 async function open(action){await type('anotar');await steps(action)}
 async function finish(hour){await steps('Mañana',hour+':00','Sí, confirmar')}
 await open('Cliente nuevo');await type('Martín');await type('+12025550103');await finish(10)
 await open('Buscar cliente');await type('martin');await steps('2. Martín · 0101');await finish(11)
 await open('Buscar cliente');await type('0103');await steps('1. Martín · 0103');await finish(12)
 await open('Frecuentes');await steps('1. Martín · 0103');await finish(13)
 await open('Cliente nuevo');await type('Otro');await type('+1 202 555 0103');await steps('Usar cliente');await finish(14)
 await open('Sin identificar');await finish(15)
 await open('Compartir contacto')
 const file=staff.article.children.at(-1).children[0]
 file.files=[{size:100,text:async()=>'BEGIN:VCARD\r\nFN:Lucía\r\nTEL;TYPE=CELL:+12025550109\r\nEND:VCARD'}]
 await file.onchange();await finish(16)
 const list=d.clients()
 assert.equal(list.length,4)
 assert.equal(list.find(x=>x.phone==='+12025550103').total,4)
 assert.equal(list.find(x=>x.phone==='+12025550101').total,1)
 assert.equal(list.find(x=>!x.phone).total,1)
 assert.equal(list.find(x=>x.phone==='+12025550109').names[0],'Lucía')
 d.db.close()
})
test('Mendoza: 12:00, respuesta válida, vencimiento 13:30 y una sola fecha fija',()=>{
 const d=demo(':memory:'),day='2099-01-05',noon=Date.parse(day)+43200000
 const b={op:'book',day,start:18,role:'staff',phone:'+12025550101',label:'Martín',weeks:3}
 const fixed=d.act(b).rows[0]
 const client=d.act({op:'book',day,start:19,role:'client',profile:'lucas'}).rows[1]
 d.act({op:'book',day,start:13,role:'client'})
 d.act({op:'book',day,start:20,role:'staff',label:'Sin identificar'})
 d.tick(noon-1);assert.equal(d.state(day).rows.filter(r=>r.confirmation).length,0)
 d.tick(noon);d.tick(noon+1000)
 assert.equal(d.db.prepare("select count(*) n from avisos where event='Confirmación solicitada'").get().n,2)
 const answer={id:client.id,day,start:19,deadline:noon+5400000,phone:'+12025550102'}
 assert.equal(d.tick(noon+1,{...answer,phone:'+12025550101'}),false)
 assert.equal(d.tick(noon+5399999,answer),true)
 assert.ok(!d.state(day).slots.includes(18))
 d.tick(noon+5400000);d.tick(noon+5400001)
 assert.ok(d.state(day).slots.includes(18))
 assert.equal(d.fixed().filter(r=>r.canceled).length,1)
 assert.equal(d.state(day).rows.find(r=>r.id===client.id).confirmation.status,'confirmed')
 assert.equal(d.clients().find(g=>g.phone===b.phone).byClient,0)
 assert.equal(d.db.prepare("select count(*) n from turns where canceled=1").get().n,1)
 assert.equal(d.state(day).rows.find(r=>r.id===fixed.id).confirmation.status,'expired')
 d.db.close()
})
test('No liberar por falta de envío, reserva tardía o pago',()=>{
 const rule=require('./daily.cjs'),day='2099-06-02',t=Date.parse(day)+43200000,config={hour:12,release:true}
 const r={day,start:19,phone:'+12025550101'}
 assert.equal(rule({...r,created:t+100},t+200,config),null)
 assert.equal(rule(r,t+5400001,config).status,'review')
 assert.equal(rule({...r,confirmation:rule(r,t,config),paid:20000},t+5400000,config).status,'review')
})
