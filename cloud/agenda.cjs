'use strict'
// Server only. Inject a restricted PostgreSQL pool after authenticating the caller.
module.exports=pool=>({
 async reserve({court,contact,start,channel,key}){
  if(!['web','whatsapp','manual'].includes(channel)||!key||!contact||!court||!start)throw Error('Missing booking data')
  const result=await pool.query('select il_calcio.book_shared($1,$2,$3,$4,$5) as id',[court,contact,start,channel,key])
  return result.rows[0].id
 },
 async agenda(court,date){
  const result=await pool.query(`select * from il_calcio.shared_agenda where court=$1 and
   starts_at >= ($2::date::timestamp at time zone 'America/Argentina/Mendoza') and
   starts_at < (($2::date+1)::timestamp at time zone 'America/Argentina/Mendoza') order by starts_at`,[court,date])
  return result.rows
 }
})
