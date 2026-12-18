function dailyCheck(row,clock,config,reply=false){
 const begin=Date.parse(row.day)+config.hour*3600000
 const start=Date.parse(row.day)+row.start*3600000
 const current=row.confirmation
 if(row.canceled||row.absent||start<=begin||clock<begin||current?.status==='confirmed'||current?.status==='review'||current?.status==='expired')return null
 if(!current){
  if(start<=clock||row.created>begin||row.paid)return null
  if(clock>=begin+5400000)return {status:"review",event:"Sin envío · revisar turno"}
  if(!row.phone||begin+5400000>=start)return {status:'review',event:row.phone?'Revisar turno cercano':'Revisar turno sin teléfono'}
  return {status:'pending',deadline:begin+5400000,event:'Confirmación solicitada'}
 }
 if(clock>=current.deadline){
  if(config.release&&!row.paid&&start>clock)return {status:'expired',event:'Cancelación por falta de respuesta',cancel:true}
  return {status:'review',event:'Sin respuesta · revisar turno'}
 }
 if(reply)return {status:'confirmed',event:'Asistencia confirmada'}
 return null
}
if(typeof module!=='undefined')module.exports=dailyCheck
