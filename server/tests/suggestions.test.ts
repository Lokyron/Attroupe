import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CATALOG } from '../../client/src/lib/articles.ts'
import { sameKey } from '../../client/src/lib/note.ts'
import { suggest } from '../../client/src/lib/suggestions.ts'

const of = (text: string, known: { label: string; uses: number }[] = [], present: string[] = []) => suggest(text, known, CATALOG.courses, present)
const names = (...a: Parameters<typeof of>) => of(...a).map((s) => s.label)
test('propositions : début de mot, accents, fautes, quantités', () => {
  assert.deepEqual(names('pom').slice(0, 2), ['Pommes', 'Pommes de terre']); assert.ok(names('pomme').includes('Pommes de terre') && names('pomme').includes('Compote de pommes'))
  assert.deepEqual(names('pommes de t'), ['Pommes de terre']); assert.equal(names('terre')[0], 'Pommes de terre')
  assert.equal(names('oeu')[0], 'Œufs'); assert.equal(names('CREME')[0], 'Crème fraîche'); assert.equal(names('pates')[0], 'Pâtes')
  assert.equal(names('pome')[0], 'Pommes'); assert.equal(names('chosp').length, 0); assert.equal(names('cihps')[0], 'Chips')
  assert.deepEqual(of('2 kg de pom')[0], { label: 'Pommes', quantity: '2 kg' }); assert.deepEqual(of('6 oeu')[0], { label: 'Œufs', quantity: '6' })
  assert.deepEqual(names('p'), []); assert.deepEqual(names('  '), []); assert.deepEqual(names('zzzz'), []); assert.ok(names('pa').length <= 6)
})
test('propositions : habitudes du groupe devant, articles présents écartés', () => {
  assert.equal(names('pom', [{ label: 'pommes de terre', uses: 4 }])[0], 'Pommes de terre')
  assert.equal(names('kom', [{ label: 'Kombucha de Lou', uses: 1 }])[0], 'Kombucha de Lou')
  assert.ok(!names('pom', [], ['pomme']).includes('Pommes')); assert.equal(names('pom', [], ['pomme'])[0], 'Pommes de terre')
})
test('catalogue sans doublon', () => { for (const list of Object.values(CATALOG)) { const keys = list.map(sameKey); assert.deepEqual(keys.filter((k, i) => keys.indexOf(k) !== i), []) } })
