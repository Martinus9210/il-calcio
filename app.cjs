const fs=require('node:fs'),http=require('node:http'),crypto=require('node:crypto')
function demo(file,config=require('./schedule.json')){
 const {db,api}=require('./motor.cjs')(file)
 db.exec('UPDATE courts SET price=20000,end=24 WHERE id=1; CREATE TABLE IF NOT EXISTS faltas(id INTEGER PRIMARY KEY)')
 db.exec(`
 CREATE TABLE IF NOT EXISTS avisos(id INTEGER PRIMARY KEY,turn INTEGER,day TEXT,hour INTEGER,event TEXT);
 CREATE TRIGGER IF NOT EXISTS crear AFTER INSERT ON turns BEGIN
 INSERT INTO avisos(turn,day,hour,event) VALUES(new.id,new.day,new.start,'Reserva'); END;
 CREATE TRIGGER IF NOT EXISTS cambiar AFTER UPDATE OF day,start,canceled ON turns BEGIN
 INSERT INTO avisos(turn,day,hour,event) VALUES(new.id,new.day,new.start,CASE WHEN new.canceled THEN 'Cancelación' ELSE 'Reprogramación' END); END;`)
 const tick=require('./reminders.cjs')(db,config)
 const users=['encargado','cliente','lucas']
 function login(){return users.map((name,i)=>{
  const password=crypto.randomUUID()
  if(db.prepare('SELECT name FROM users WHERE name=?').get(name)){
   const salt=crypto.randomUUID()
   db.prepare('UPDATE users SET salt=?,hash=? WHERE name=?').run(salt,crypto.scryptSync(password,salt,64).toString('hex'),name)
   return api({op:'login',name,password}).token
  }
  return api({op:'register',first:!db.prepare('SELECT name FROM users').get(),name,password}).token
 })
 }
 let tokens=login(),renew=Date.now()+7*3600000
 function state(day){
 const now=Date.now()-10800000,today=new Date(now).toISOString().slice(0,10)
 day=day||today
 if(!/^\d{4}-\d\d-\d\d$/.test(day)||new Date(day).toISOString().slice(0,10)!==day)throw Error('Fecha inválida')
 const rows=db.prepare('SELECT t.*,coalesce((select sum(amount) from payments where turn=t.id),0) paid, f.id IS NOT NULL absent FROM turns t LEFT JOIN faltas f ON f.id=t.id WHERE day=? ORDER BY start').all(day)
 const slots=Array.from({length:15},(_,i)=>i+9).filter(h=>Date.parse(day)+h*3600000>now&&!rows.some(r=>!r.canceled&&r.start===h))
 for(const row of rows){
   row.confirmation=db.prepare('SELECT status,deadline FROM confirmation WHERE turn=?').get(row.id)
   row.phone=row.owner==='cliente'?'+12025550101':row.owner==='lucas'?'+12025550102':db.prepare("SELECT phone FROM contacts WHERE '@'||id=?").get(row.owner)?.phone
   row.manual=row.owner==='encargado'||row.owner.startsWith('@')
   row.label=row.manual?(db.prepare("SELECT label FROM contacts WHERE '@'||id=?").get(row.owner)?.label||'Mostrador'):row.owner==='cliente'?'Martín':'Lucas'
 }
 return {day,today,now,rows,slots}
 }
 function act(b){
 if(Date.now()>=renew){tokens=login();renew=Date.now()+7*3600000}
 const {op,id,day,start,amount}=b,staff=b.role==='staff',token=tokens[staff?0:b.profile==='lucas'?2:1]
 if(!['staff','client'].includes(b.role))throw Error('Perfil inválido')
 if(op==='confirmAttendance'){
 if(staff||!tick(Date.now()-10800000,{...b,phone:b.profile==='lucas'?'+12025550102':'+12025550101'}))throw Error('El pedido de confirmación ya no está disponible.')
 return state(day)
 }
 if(op==='book'){
 if(!Number.isInteger(start)||!day)throw Error('Horario inválido')
 let owner
 if(b.weeks!==undefined&&(!staff||!b.label||!Number.isInteger(b.weeks)||b.weeks<2||b.weeks>52))throw Error('Elegí de 2 a 52 semanas y un cliente')
 if(staff&&b.label!==undefined){
   const label=String(b.label).trim()
   if(!/^[\p{L}][\p{L} .'-]{0,39}$/u.test(label))throw Error('Ingresá un nombre de hasta 40 letras')
   const raw=String(b.phone??'').trim()
   const phone=raw.replace(/[ ()-]/g,'').replace(/^00/,'+').replace(/^(?=\d)/,'+')
   if(raw&&!/^\+[1-9]\d{7,14}$/.test(phone))throw Error('Ingresá el teléfono con código de país o dejalo vacío')
   let contact=phone&&db.prepare("SELECT id FROM contacts WHERE phone=? AND label=?").get(phone,label)
   if(!contact){
    api({op:'contact',label,phone},token)
    contact=db.prepare("SELECT id FROM contacts WHERE phone=? AND label=? ORDER BY id DESC").get(phone,label)
   }
   owner='@'+contact.id
 }
 api({op,id:1,len:1,total:20000,start,day,owner,weeks:b.weeks},token)
 }else if(op==='move'){
 if(!staff||!Number.isInteger(start)||start>=24)throw Error('Revisá el horario')
 api({op,id,day,start,court:1,fromDay:b.fromDay,fromStart:b.fromStart,fromCourt:1},token)
 }else if(op==='absent'){
 const r=state(day).rows.find(x=>x.id===id&&!x.canceled)
 if(!staff||!r||Date.parse(day)+r.end*3600000>Date.now()-10800000)throw Error('Esperá al final del turno')
 db.prepare('INSERT OR IGNORE INTO faltas VALUES(?)').run(id)
 }else if(op==='pay'||op==='cancel'){
 if(op==='pay'&&db.prepare('SELECT paid FROM agenda WHERE id=?').get(id)?.paid!==b.before)throw Error('Saldo actualizado. Revisá el pago.')
 api({op,id,amount,fromDay:b.fromDay,fromStart:b.fromStart},token)
 }else throw Error('Acción inválida')
 return state(day)
 }
 function fixed(){
   return db.prepare("SELECT t.id,t.day,t.start,t.canceled,t.total,f.series,f.original,f.hour,c.label,coalesce(a.paid,0) paid FROM fixed f JOIN turns t ON t.id=f.turn JOIN contacts c ON t.owner='@'||c.id LEFT JOIN agenda a ON a.id=t.id ORDER BY f.turn DESC").all()
 }
 function clients(){
  const groups=new Map()
  const rows=db.prepare(`SELECT t.id,t.day,t.start,t.canceled,t.owner,c.label,c.phone,x.actor,
   f.turn IS NOT NULL fixed,a.id IS NOT NULL absent
   FROM turns t LEFT JOIN contacts c ON '@'||c.id=t.owner
   LEFT JOIN cancel_actor x ON x.turn=t.id LEFT JOIN fixed f ON f.turn=t.id
   LEFT JOIN faltas a ON a.id=t.id ORDER BY t.day DESC,t.start DESC,t.id DESC`).all()
  for(const row of rows){
   const profile=row.owner==='cliente'?['Martín','+12025550101']:row.owner==='lucas'?['Lucas','+12025550102']:null
   const label=profile?.[0]||row.label||'Mostrador',phone=profile?.[1]||row.phone||''
   const key=phone||'sin-'+row.id
   if(!groups.has(key))groups.set(key,{phone,names:[],total:0,canceled:0,byClient:0,history:[]})
   const g=groups.get(key)
   if(!g.names.includes(label))g.names.push(label)
   g.total++;g.canceled+=row.canceled
   if(row.actor==='Cliente')g.byClient++
   g.history.push({...row,label,source:profile?'WhatsApp':row.fixed?'Fijo':'Manual'})
  }
  return [...groups.values()]
 }
 const host='127.0.0.1:38752'
 const server=http.createServer(async(req,res)=>{
 try{
 if(req.headers.host!==host)throw Error('Host inválido')
 const u=new URL(req.url,'http://'+host)
 res.setHeader('Cache-Control','no-store')
 if(['/attendance','/agenda','/fijos','/clientes','/avisos'].includes(u.pathname))tick()
 if(u.pathname==='/attendance'){
 return res.end(JSON.stringify(state().rows.filter(r=>r.confirmation)))
 }
 if(req.method==='POST'){
 if(req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json')throw Error('Origen inválido')
 let s='';for await(const c of req){s+=c;if(s.length>4096)throw Error('Mensaje largo')}
 return res.end(JSON.stringify(act(JSON.parse(s))))
 }
 if(u.pathname==='/clientes')return res.end(JSON.stringify(clients()))
 if(u.pathname==='/avisos')return res.end(JSON.stringify(db.prepare("SELECT v.*,CASE WHEN owner='cliente' THEN 'Martín' WHEN owner='lucas' THEN 'Lucas' ELSE coalesce(c.label,'Mostrador') END label FROM avisos v JOIN turns t ON t.id=v.turn LEFT JOIN contacts c ON '@'||c.id=t.owner ORDER BY v.id DESC LIMIT 60").all().reverse()))
 const a=state(u.searchParams.get('day'))
 if(u.pathname==='/fijos')return res.end(JSON.stringify({rows:fixed(),now:a.now,today:a.today}))
 if(u.pathname==='/agenda')return res.end(JSON.stringify(a))
 if(u.pathname==='/csv'){
 res.setHeader('Content-Type','text/csv;charset=utf-8')
 res.setHeader('Content-Disposition','attachment; filename=agenda-'+a.day+'.csv')
 return res.end('\ufeffFecha;Hora;Cliente;Origen;Estado;Reservado;Cobrado;Pendiente\r\n'+a.rows.map(r=>[a.day,r.start+':00',r.label,r.manual?'Manual':'WhatsApp',r.canceled?'Cancelado':r.absent?'Ausente':'Confirmado',r.canceled?0:r.total,r.paid,r.canceled?0:r.total-r.paid].join(';')).join('\r\n'))
 }
 res.setHeader('Content-Type','text/html;charset=utf-8');res.end(fs.readFileSync(__dirname+(u.pathname==='/admin/clientes'?'/clientes.html':u.pathname==='/admin/fijos'?'/admin.html':u.pathname==='/admin'?'/index.html':'/chat.html')))
 }catch(e){res.writeHead(400);res.end(JSON.stringify({error:e.message}))}
 })
 let timer
 server.on('listening',()=>{tick();timer=setInterval(()=>tick(),15000);timer.unref()})
 server.on('close',()=>clearInterval(timer))
 return {server,db,state,act,fixed,clients,tick}
}
module.exports=demo
if(require.main===module){
 process.chdir(__dirname);fs.mkdirSync('data',{recursive:true})
 demo('data/demo.sqlite').server.listen(38752,'127.0.0.1',()=>console.log('http://127.0.0.1:38752'))
}

