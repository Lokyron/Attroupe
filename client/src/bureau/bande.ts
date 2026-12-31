import type { Person } from '../ui/people.tsx'
import ines from './vitrine/ines.webp'
import jade from './vitrine/jade.webp'
import lou from './vitrine/lou.webp'
import malo from './vitrine/malo.webp'
import noa from './vitrine/noa.webp'
import remi from './vitrine/remi.webp'
import sam from './vitrine/sam.webp'
import zoe from './vitrine/zoe.webp'

/** La bande inventée de la page de présentation. */
const who = (displayName: string, avatarUrl: string | null): Person => ({ displayName, avatarUrl })
export const LOU = who('Lou', lou), SAM = who('Sam', sam), NOA = who('Noa', noa), INES = who('Inès', ines), MALO = who('Malo', malo), ZOE = who('Zoé', zoe), JADE = who('Jade', jade), REMI = who('Rémi', remi)
export const TOI = who('Toi', null)
