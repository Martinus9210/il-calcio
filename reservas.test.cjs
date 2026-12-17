const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const html = require('fs').readFileSync('dist/index.html','utf8')
test('Reservar, impedir duplicados, consultar agenda y cancelar', () => {
  const elements = {}
  const ctx = vm.createContext({document:{getElementById(id){return elements[id] ??= {showModal(){},close(){}}}}, navigator:{}, localStorage:{getItem(){},setItem(){}}})
  const run = script => vm.runInContext(script,ctx)
  run(html.split('<script>')[1].split('</script>')[0])
  run('d=1; const dateTest=day(1), hourTest=hours.find(h=>!busy(dateTest,0,h));')
  const confirm = "ask(dateTest,0,hourTest,false); $('ok').onclick()"
  run(confirm)
  run(confirm)
  assert.equal(run('book.length'),1)
  run('view=2;draw()')
  assert.match(elements.screen.innerHTML,/Mi turno/)
  run("ask(dateTest,0,hourTest,true); $('ok').onclick()")
  assert.equal(run('busy(dateTest,0,hourTest)'),false)
})
