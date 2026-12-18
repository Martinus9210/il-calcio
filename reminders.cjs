const dailyCheck=require('./daily.cjs')
module.exports=function reminders(db,config){
 db.exec(`
 CREATE TABLE IF NOT EXISTS booked_time(turn INTEGER PRIMARY KEY,created INTEGER);
 CREATE TRIGGER IF NOT EXISTS booked_clock AFTER INSERT ON turns BEGIN
 INSERT INTO booked_time VALUES(new.id,unixepoch()*1000-10800000); END;
 CREATE TRIGGER IF NOT EXISTS moved_clock AFTER UPDATE OF day,start ON turns BEGIN
 INSERT OR REPLACE INTO booked_time VALUES(new.id,unixepoch()*1000-10800000); END;
 CREATE TABLE IF NOT EXISTS confirmation(turn INTEGER PRIMARY KEY,status TEXT,deadline INTEGER);
 CREATE TRIGGER IF NOT EXISTS reset_confirmation AFTER UPDATE OF day,start,canceled ON turns BEGIN DELETE FROM confirmation WHERE turn=new.id; END;`)
 function tick(clock=Date.now()-10800000,reply=null){
 const day=new Date(clock).toISOString().slice(0,10)
 db.exec('BEGIN IMMEDIATE')
 try{
 const rows=db.prepare(`SELECT t.*,bt.created,CASE owner WHEN 'cliente' THEN '+12025550101' WHEN 'lucas' THEN '+12025550102' ELSE c.phone END phone,q.status,q.deadline FROM agenda t LEFT JOIN booked_time bt ON bt.turn=t.id LEFT JOIN contacts c ON '@'||c.id=t.owner LEFT JOIN confirmation q ON q.turn=t.id WHERE t.day=?`).all(day)
 let accepted=false
 for(const r of rows){
  r.confirmation=r.status?{status:r.status,deadline:r.deadline}:null
  const match=reply&&reply.id===r.id&&reply.day===day&&reply.start===r.start&&reply.phone===r.phone&&reply.deadline===r.deadline
  const change=dailyCheck(r,clock,config,match)
  if(!change)continue
  if(change.status==='confirmed')accepted=true
  if(change.cancel){
   db.prepare('UPDATE turns SET canceled=1 WHERE id=?').run(r.id)
   db.prepare('UPDATE avisos SET event=? WHERE id=(SELECT max(id) FROM avisos WHERE turn=?)').run(change.event,r.id)
   db.prepare("INSERT INTO cancel_actor VALUES(?,'Sistema')").run(r.id)
  }
  db.prepare('INSERT OR REPLACE INTO confirmation VALUES(?,?,?)').run(r.id,change.status,change.deadline??null)
  if(!change.cancel)db.prepare('INSERT INTO avisos(turn,day,hour,event) VALUES(?,?,?,?)').run(r.id,r.day,r.start,change.event)
 }
 db.exec('COMMIT')
 return accepted
 }catch(e){db.exec('ROLLBACK');throw e}
 }
 return tick
}
