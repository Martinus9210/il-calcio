const {DatabaseSync}=require('node:sqlite'),fs=require('node:fs'),http=require('node:http'),crypto=require('node:crypto'),path=require('node:path')
const url='http://127.0.0.1:38741'
function open(file){
 const db=new DatabaseSync(file),sessions=new Map()
 const all=(sql,...args)=>db.prepare(sql).all(...args),one=(...args)=>all(...args)[0],run=(sql,...args)=>db.prepare(sql).run(...args)
 db.exec(`PRAGMA busy_timeout=3000;
 CREATE TABLE IF NOT EXISTS users(name TEXT PRIMARY KEY,hash TEXT,salt TEXT,role TEXT);
 CREATE TABLE IF NOT EXISTS courts(id INTEGER PRIMARY KEY,name TEXT,price INTEGER,start INTEGER,end INTEGER);
 CREATE TABLE IF NOT EXISTS turns(id INTEGER PRIMARY KEY,owner TEXT,court INTEGER,day TEXT,start INTEGER,end INTEGER,total INTEGER,canceled INTEGER DEFAULT 0);
 CREATE TABLE IF NOT EXISTS payments(turn INTEGER,amount INTEGER,at TEXT DEFAULT CURRENT_TIMESTAMP);
 CREATE TABLE IF NOT EXISTS cancel_actor(turn INTEGER PRIMARY KEY,actor TEXT);
 CREATE TABLE IF NOT EXISTS fixed(turn INTEGER PRIMARY KEY,series TEXT,original TEXT,hour INTEGER);
 CREATE VIEW IF NOT EXISTS agenda AS SELECT *,coalesce((select sum(amount) from payments where turn=turns.id),0) paid FROM turns WHERE canceled=0;`)
 if(!one('SELECT id FROM courts'))db.exec("INSERT INTO courts VALUES(1,'Cancha 1',30000,9,25),(2,'Cancha 2',30000,9,25),(3,'Pádel',18000,9,25),(4,'Quincho',45000,9,25)")
 db.exec(`
 CREATE TABLE IF NOT EXISTS contacts(id INTEGER PRIMARY KEY,label TEXT,phone TEXT);
 CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY,label TEXT UNIQUE,price INTEGER,stock INTEGER);
 CREATE TABLE IF NOT EXISTS ledger(id INTEGER PRIMARY KEY,kind TEXT,label TEXT,amount INTEGER,at TEXT DEFAULT CURRENT_TIMESTAMP);
 CREATE TABLE IF NOT EXISTS stocklog(id INTEGER PRIMARY KEY,product INTEGER,delta INTEGER,at TEXT DEFAULT CURRENT_TIMESTAMP);
 `)
 db.exec('CREATE TABLE IF NOT EXISTS shifts(day TEXT PRIMARY KEY,opening INTEGER,expected INTEGER,counted INTEGER)')
 function snapshot(){
  if(file===':memory:')return
  const dir=path.join(path.dirname(file),'respaldos')
  fs.mkdirSync(dir,{recursive:true})
  const day=new Date(Date.now()-10800000).toISOString().slice(0,10)
  const dest=path.join(dir,day+'.sqlite'),tmp=dest+'.'+crypto.randomUUID()
  db.prepare('VACUUM INTO ?').run(tmp)
  fs.renameSync(tmp,dest)
 }
 let backupError=false
 db.exec(`
 CREATE TABLE IF NOT EXISTS requests(code TEXT PRIMARY KEY,day TEXT,court INTEGER,start INTEGER,price INTEGER,status TEXT DEFAULT 'Pendiente',created TEXT DEFAULT CURRENT_TIMESTAMP);
 CREATE TABLE IF NOT EXISTS request_turns(code TEXT PRIMARY KEY,turn INTEGER);
 CREATE TABLE IF NOT EXISTS tournaments(id INTEGER PRIMARY KEY,label TEXT,teams TEXT);
 CREATE TABLE IF NOT EXISTS matches(id INTEGER PRIMARY KEY,tournament INTEGER,home TEXT,away TEXT,a INTEGER,b INTEGER);
 CREATE TABLE IF NOT EXISTS discounts(turn INTEGER PRIMARY KEY,label TEXT,percent INTEGER,original INTEGER);
 CREATE TABLE IF NOT EXISTS brand(id INTEGER PRIMARY KEY,color TEXT,logo TEXT);
 `)
 function dashboard(){
  return {
   canceled:all('SELECT * FROM turns WHERE canceled=1'),receipts:all("SELECT rowid AS id,turn,amount,datetime(at,'-3 hours') stamp FROM payments ORDER BY at DESC"),
   shifts:all("SELECT * FROM shifts"),backupError,contacts:all("SELECT '@'||id AS owner,label,phone FROM contacts UNION ALL SELECT name,name,'' FROM users WHERE role='cliente' ORDER BY label"),
   products:all('SELECT * FROM products ORDER BY label'),
   ledger:all(`SELECT 'Turnos' kind,'Turno #'||turn label,amount,datetime(at,'-3 hours') stamp FROM payments
     UNION ALL SELECT kind,label,amount,datetime(at,'-3 hours') stamp FROM ledger ORDER BY stamp DESC`)
  }
 }
 const check=(v,m='Datos inválidos')=>{if(!v)throw new Error(m)}
 const hash=(p,s)=>crypto.scryptSync(p,s,64).toString('hex')
 function action(b,token){
 const {op,id,day,start,len,amount}=b
 const setup=!one('SELECT name FROM users')
 if(op==='logout'){sessions.delete(token);return {setup}}
 if(op==='login'||op==='register'){
  const name=String(b.name).trim().toLowerCase(),p=b.password
  check(typeof b.name==='string'&&/^[a-z0-9._-]{3,30}$/.test(name)&&typeof p==='string'&&p.length>=10&&p.length<=128,'Usuario de 3 a 30 caracteres sin espacios ni tildes y contraseña de 10 a 128 caracteres.')
  let u=one('SELECT * FROM users WHERE name=?',name)
  if(op==='register'){
   check(!u,'Usuario en uso')
   check(Boolean(b.first)===setup,'Actualizá la página')
   let salt=crypto.randomBytes(16).toString('hex')
   run('INSERT INTO users VALUES(?,?,?,?)',name,hash(p,salt),salt,setup?'admin':'cliente')
  }else check(u&&crypto.timingSafeEqual(Buffer.from(u.hash),Buffer.from(hash(p,u.salt))),'Usuario o contraseña incorrectos')
  sessions.delete(token)
  token=crypto.randomBytes(32).toString('hex')
  sessions.set(token,{name,expires:Date.now()+28800000})
  return {token}
 }
 const session=sessions.get(token)
 if(!session||session.expires<Date.now()){check(op==='state','Ingresá nuevamente');return {setup}}
 const name=session.name,role=one('SELECT role FROM users WHERE name=?',name).role,admin=role==='admin',staff=admin||role==='empleado'
 const now=Date.now()-10800000,today=new Date(now).toISOString().slice(0,10)
 const future=(d,h)=>Date.parse(d+'T00:00:00Z')+h*3600000>now
 if(op==='state'){
 const extra=staff?dashboard():{}
 if(staff){
  extra.requests=all("SELECT * FROM requests WHERE status='Pendiente' AND day>=? ORDER BY created",today)
  extra.discounts=all("SELECT * FROM discounts")
  if(!admin){
   for(const k of ['ledger','shifts','products','canceled'])delete extra[k]
   extra.contacts=extra.contacts.map(x=>({...x,phone:''}))
  }else{
   extra.accounts=all("SELECT name,role FROM users WHERE role!='admin'")
   extra.tournaments=all('SELECT * FROM tournaments ORDER BY id DESC')
   extra.matches=all('SELECT * FROM matches ORDER BY id')
  }
 }
 return {...extra,brand:one('SELECT * FROM brand'),name,admin,staff,today,now,courts:all('SELECT * FROM courts'),busy:all('SELECT day,court,start,end FROM agenda WHERE day>=?',new Date(now-86400000).toISOString().slice(0,10)),rows:all('SELECT * FROM agenda WHERE owner=? OR ? ORDER BY day,start',name,+staff)}
 }
 if(op==='brand'){
  check(admin&&/^#[a-f0-9]{6}$/i.test(b.color)&&typeof b.logo==='string'&&(!b.logo||/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(b.logo))&&b.logo.length<100000)
  run('INSERT OR REPLACE INTO brand VALUES(1,?,?)',b.color,b.logo);return {}
 }
 if(op==='role'){
  check(admin&&['empleado','cliente'].includes(b.role)&&one("SELECT name FROM users WHERE name=? AND role!='admin'",b.user))
  run('UPDATE users SET role=? WHERE name=?',b.role,b.user)
  for(const [key,value] of sessions)if(value.name===b.user)sessions.delete(key)
  return {}
 }
 if(op==='tournament'){
  check(admin&&typeof b.label==='string'&&b.label.trim()&&b.label.length<=50&&Array.isArray(b.teams))
  const teams=b.teams.map(v=>String(v).trim())
  check(teams.length>=2&&teams.length<=16&&teams.every(x=>x&&x.length<=40)&&new Set(teams.map(x=>x.toLowerCase())).size===teams.length,'Ingresá entre 2 y 16 equipos distintos')
  const tid=run('INSERT INTO tournaments(label,teams) VALUES(?,?)',b.label,JSON.stringify(teams)).lastInsertRowid
  for(let i=0;i<teams.length;i++)for(const away of teams.slice(i+1))run('INSERT INTO matches(tournament,home,away) VALUES(?,?,?)',tid,teams[i],away)
  return {}
 }
 if(op==='score'){
  check(admin&&[b.a,b.b].every(v=>Number.isInteger(v)&&v>=0&&v<=99)&&one('SELECT id FROM matches WHERE id=?',id))
  run('UPDATE matches SET a=?,b=? WHERE id=?',b.a,b.b,id);return {}
 }
 if(op==='request'){
  check(staff)
  const r=one("SELECT * FROM requests WHERE code=? AND status='Pendiente'",b.code)
  check(r,'Solicitud ya procesada')
  if(b.accept===true){
   const c=one('SELECT * FROM courts WHERE id=?',r.court)
   check(c&&c.price===r.price&&r.start>=c.start&&r.start+1<=c.end&&future(r.day,r.start)&&!one('SELECT id FROM agenda WHERE day=? AND court=? AND start<? AND end>?',r.day,r.court,r.start+1,r.start),'Turno ocupado, vencido o tarifa modificada')
   const client=run("INSERT INTO contacts(label,phone) VALUES(?, '')",'WiFi '+r.code.slice(0,8)).lastInsertRowid
   const booked=run('INSERT INTO turns(owner,court,day,start,end,total) VALUES(?,?,?,?,?,?)','@'+client,r.court,r.day,r.start,r.start+1,r.price)
   run('INSERT INTO request_turns VALUES(?,?)',r.code,booked.lastInsertRowid)
  }
  run('UPDATE requests SET status=? WHERE code=?',b.accept===true?'Confirmada':'Rechazada',r.code);return {}
 }
 const shift=one('SELECT * FROM shifts WHERE day=?',today)
 if(['sale','pay','expense'].includes(op))check(!shift||shift.counted===null,'La caja de hoy ya está cerrada')
 if(op==='openCash'||op==='closeCash'){
  check(admin&&day===today&&Number.isSafeInteger(amount)&&amount>=0&&amount<=1e12,'Revisá fecha e importe')
  if(op==='openCash'){
   check(!shift,'La caja ya tiene apertura')
   run('INSERT INTO shifts(day,opening) VALUES(?,?)',today,amount)
  }else{
   check(shift&&shift.counted===null,'Verificá la apertura de caja')
   const expected=dashboard().ledger.filter(x=>x.stamp.startsWith(today)).reduce((a,x)=>a+x.amount,shift.opening)
   check(expected===b.expected,'Cambió el saldo. Actualizá antes de cerrar.')
   run('UPDATE shifts SET expected=?,counted=? WHERE day=?',expected,amount,today)
  }
  return {}
 }
 if(['contact','product','restock','sale','expense'].includes(op)){
  check(admin,'Sin acceso')
  const label=typeof b.label==='string'?b.label.trim():''
  const valid=x=>Number.isSafeInteger(x)&&x>0&&x<=100000000
  if(['contact','product','expense'].includes(op))check(label&&label.length<=60,'Revisá el nombre')
  if(op==='contact'){
   check(typeof b.phone==='string'&&b.phone.length<=30)
   if(id)run('UPDATE contacts SET label=?,phone=? WHERE id=?',label,b.phone,id)
   else run('INSERT INTO contacts(label,phone) VALUES(?,?)',label,b.phone)
  }else if(op==='expense'){
   check(valid(amount))
   run("INSERT INTO ledger(kind,label,amount) VALUES('Egreso',?,?)",label,-amount)
  }else if(op==='product'){
   check(valid(b.price))
   if(id)run('UPDATE products SET label=?,price=? WHERE id=?',label,b.price,id)
   else run('INSERT INTO products(label,price,stock) VALUES(?,?,0)',label,b.price)
  }else{
   const p=one('SELECT * FROM products WHERE id=?',id)
   check(p&&valid(b.qty)&&b.qty<=10000)
   const delta=op==='sale'?-b.qty:b.qty
   check(p.stock+delta>=0,'Stock insuficiente')
   if(op==='sale'){
    check(b.price===p.price,'Cambió el precio. Actualizá la pantalla.')
    run("INSERT INTO ledger(kind,label,amount) VALUES('Buffet',?,?)",b.qty+' × '+p.label,p.price*b.qty)
   }
   run('UPDATE products SET stock=stock+? WHERE id=?',delta,id)
   run('INSERT INTO stocklog(product,delta) VALUES(?,?)',id,delta)
  }
  return {}
 }
 if(op==='court'){
  check(admin&&typeof b.name==='string'&&b.name.trim()&&b.name.length<=40&&[start,b.end,b.price].every(Number.isSafeInteger)&&start>=1&&start<b.end&&b.end<=25&&b.price>0&&b.price<=100000000&&b.price%2===0,'Revisá horario y tarifa. Usá un precio par en pesos.')
  if(id)run('UPDATE courts SET name=?,price=?,start=?,end=? WHERE id=?',b.name.trim(),b.price,start,b.end,id)
  else run('INSERT INTO courts(name,price,start,end) VALUES(?,?,?,?)',b.name.trim(),b.price,start,b.end)
 }else if(op==='book'){
  const c=one('SELECT * FROM courts WHERE id=?',id)
  check(c&&/^\d{4}-\d\d-\d\d$/.test(day)&&new Date(day).toISOString().slice(0,10)===day&&day>=today&&Number.isInteger(start*2)&&typeof start==='number'&&[1,1.5,2].includes(len)&&start>=c.start&&start+len<=c.end&&future(day,start)&&c.price*len===b.total,'Revisá la fecha, horario y precio')
  check(!one('SELECT id FROM agenda WHERE day=? AND court=? AND start<? AND end>?',day,id,start+len,start),'Ese horario ya está ocupado')
  const owner=b.owner||name
  check(owner===name||staff&&(one("SELECT name FROM users WHERE name=? AND role='cliente'",owner)||one("SELECT id FROM contacts WHERE '@'||id=?",owner)),'Cliente inválido')
  const weeks=b.weeks??1
  check(Number.isInteger(weeks)&&weeks>=1&&weeks<=(staff?52:1),'Cantidad de semanas inválida')
  const series=weeks>1?crypto.randomUUID():null
   for(let i=0;i<weeks;i++){
   const target=new Date(Date.parse(day)+604800000*i).toISOString().slice(0,10)
   check(!one('SELECT id FROM agenda WHERE day=? AND court=? AND start<? AND end>?',target,id,start+len,start),'Conflicto el '+target+'. No se guardó la serie.')
   const inserted=run('INSERT INTO turns(owner,court,day,start,end,total) VALUES(?,?,?,?,?,?)',owner,id,target,start,start+len,b.total)
    if(series)run('INSERT INTO fixed VALUES(?,?,?,?)',inserted.lastInsertRowid,series,target,start)
  }
 }else{
  const t=one('SELECT * FROM agenda WHERE id=?',id)
  check(t&&(staff||t.owner===name),'Sin acceso')
  if(op==='discount'){
   check(admin&&Number.isInteger(b.percent)&&b.percent>0&&b.percent<=100&&typeof b.label==='string'&&b.label.trim()&&b.label.length<=45&&!one('SELECT turn FROM discounts WHERE turn=?',id),'Revisá la promoción. Solo se admite una por turno.')
   const total=Math.round(t.total*(100-b.percent)/100)
   check(total>=t.paid,'El descuento supera el saldo')
   run('INSERT INTO discounts VALUES(?,?,?,?)',id,b.label,b.percent,t.total)
   run('UPDATE turns SET total=? WHERE id=?',total,id)
  }else if(op==='move'){
   const c=one('SELECT * FROM courts WHERE id=?',b.court)
   const end=start+t.end-t.start
   check(staff&&c&&future(t.day,t.start)&&t.day===b.fromDay&&t.start===b.fromStart&&t.court===b.fromCourt,'Actualizá la agenda antes de mover el turno')
   check(typeof day==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(day)&&new Date(day).toISOString().slice(0,10)===day&&day>=today&&typeof start==='number'&&Number.isInteger(2*start)&&start>=c.start&&end<=c.end&&future(day,start),'Destino fuera del horario disponible')
   check(!one('SELECT id FROM agenda WHERE day=? AND court=? AND start<? AND end>? AND id<>?',day,c.id,end,start,id),'El destino se superpone con otro turno')
   run('UPDATE turns SET day=?,start=?,end=?,court=? WHERE id=?',day,start,end,c.id,id)
  }else if(op==='cancel'){
   if(b.fromDay!==undefined)check(t.day===b.fromDay&&t.start===b.fromStart,'Turno modificado. Actualizá la agenda.')
   check(!t.paid&&future(t.day,t.start),'Turno con pago o iniciado')
   run('UPDATE turns SET canceled=1 WHERE id=?',id)
   run('INSERT INTO cancel_actor VALUES(?,?)',id,staff?'Personal':'Cliente')
  }else{
   check(op==='pay'&&staff&&Number.isSafeInteger(amount)&&amount>0&&amount<=t.total-t.paid,'Revisá el monto o tus permisos')
   run('INSERT INTO payments(turn,amount) VALUES(?,?)',id,amount)
  }
 }
 return {}
 }
 function api(b,t){
 db.exec('BEGIN IMMEDIATE')
 try{let out=action(b,t);db.exec('COMMIT')
 if(!['state','login','logout'].includes(b.op)){
  try{snapshot();backupError=false}catch{backupError=true}
 }
 return out}catch(e){db.exec('ROLLBACK');throw e}
 }
 const server=http.createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Frame-Options','DENY')
 if('http://'+req.headers.host!==url)return res.writeHead(403).end()
 if(req.method==='GET'&&req.url.split('?')[0]==='/nube')return res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'}).end(fs.readFileSync(path.join(__dirname,'cloud.html')))
 if(req.method==='GET'&&req.url==='/')return res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'}).end(fs.readFileSync(path.join(__dirname,'index.html')))
 if(req.url!=='/api'||req.method!=='POST'||req.headers.origin!==url)return res.writeHead(403).end()
 try{
 let body='';req.setEncoding('utf8');for await(const chunk of req){body+=chunk;check(body.length<105000)}
 const result=api(JSON.parse(body),req.headers.cookie?.match(/(?:^|; )calcio=(\w+)/)?.[1])
 if(result.token){res.setHeader('Set-Cookie','calcio='+result.token+'; HttpOnly; SameSite=Strict; Path=/');delete result.token}
 res.end(JSON.stringify(result))
 }catch(e){res.writeHead(400).end(JSON.stringify({error:e.code?'No se pudo guardar. Revisá los datos.':e.message}))}
 })
 server.on('close',()=>db.close())
 return {server,api,db}
}
module.exports=open
if(require.main===module){
 const dir=path.join(__dirname,'data');fs.mkdirSync(dir,{recursive:true})
 open(path.join(dir,'club.sqlite')).server.listen(38741,'127.0.0.1',()=>{
 console.log('Il Calcio · '+url+' · Ctrl+C para cerrar')
 if(process.argv.includes('--open'))require('node:child_process').spawn('explorer.exe',[url])
 })
}
