import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseNote, sameKey, splitQuantity } from '../../client/src/lib/note.ts'

test('note : article et quantité', () => {
  const cases: [string, string, string | null][] = [
    ['2 kg de pommes', 'Pommes', '2 kg'], ['500g farine', 'Farine', '500g'], ['1,5 L de lait', 'Lait', '1,5 L'], ['3 paquets de chips', 'Chips', '3 paquets'], ["2 bouteilles d'eau", 'Eau', '2 bouteilles'],
    ['1 boîte de l’épicerie', 'Épicerie', '1 boîte'], ['6 œufs', 'Œufs', '6'], ['3x lait', 'Lait', '3'], ['3 x lait', 'Lait', '3'], ['x3 citrons', 'Citrons', '3'], ['Lait x3', 'Lait', '3'], ['Lait ×2', 'Lait', '2'],
    ['Farine 500 g', 'Farine', '500 g'], ['Vin (2 bouteilles)', 'Vin', '2 bouteilles'], ['Vin : 2 bouteilles', 'Vin', '2 bouteilles'], ['Vin (x2)', 'Vin', '2'], ['Pain: 2', 'Pain', '2'], ['Chips - 2 paquets', 'Chips', '2 paquets'],
    ['Coca 33 cl x6', 'Coca 33 cl', '6'], ['2 ou 3 citrons', 'Citrons', '2 ou 3'], ['1/2 pastèque', 'Pastèque', '1/2'], ['½ pastèque', 'Pastèque', '½'], ['3 sacs poubelle', 'Sacs poubelle', '3'], ['1 sac à dos', 'Sac à dos', '1'], ['2 baguettes', 'Baguettes', '2'],
    // Dans le doute, la ligne reste entière.
    ['7 Up', '7 Up', null], ['7up', '7up', null], ['Coca 0', 'Coca 0', null], ['Farine T55', 'Farine T55', null], ['Piles AA pour la lampe', 'Piles AA pour la lampe', null], ['Pain, lait et beurre', 'Pain, lait et beurre', null],
    ['Tomates, bien mûres', 'Tomates, bien mûres', null], ['3 en 1 lessive', '3 en 1 lessive', null], ['14 h dentiste', '14 h dentiste', null], ['1664', '1664', null], ['2027 agenda', '2027 agenda', null], ['06 12 34 56 78', '06 12 34 56 78', null],
    ['50 cl', '50 cl', null], ['Ampoule 40 W', 'Ampoule 40 W', null], ['iPad', 'iPad', null], ['Grenadine', 'Grenadine', null], ['2 grenades', 'Grenades', '2'], ['Boule 8', 'Boule 8', null],
  ]
  for (const [text, label, quantity] of cases) assert.deepEqual(splitQuantity(text), { label, quantity }, text)
})
test('note : puces, cases, titres et lignes vides', () => {
  const got = parseNote('# Courses\r\n\r\n- Pain\n• 2 kg de pommes\n•Sel\n[ ] Lait x3\n- [x] Beurre\n☑ Riz\n1. Thon\n2) 6 œufs\nFrais :\n   \n---\n~~Vieux~~\n1.5 L de jus\n')
  assert.deepEqual(got.map((l) => [l.label, l.quantity, l.checked, l.heading]), [
    ['Courses', null, false, true], ['Pain', null, false, false], ['Pommes', '2 kg', false, false], ['Sel', null, false, false], ['Lait', '3', false, false], ['Beurre', null, true, false], ['Riz', null, true, false],
    ['Thon', null, false, false], ['Œufs', '6', false, false], ['Frais', null, false, true], ['Vieux', null, true, false], ['Jus', '1.5 L', false, false]])
  assert.equal(got[4]!.raw, 'Lait x3'); assert.deepEqual(parseNote(' \n\n'), [])
  assert.equal(sameKey('Œufs'), sameKey('oeuf')); assert.equal(sameKey('PÂTES'), sameKey('pâte')); assert.notEqual(sameKey('Pâté'), sameKey('Pâtes')); assert.equal(sameKey('Cafés'), sameKey('café')); assert.notEqual(sameKey('Riz'), sameKey('Ris de veau'))
})
