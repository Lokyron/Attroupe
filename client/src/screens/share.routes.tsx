import type { RouteList } from '../App.tsx'
import { AlbumPage, AlbumsPage } from './share/albums.tsx'
import { ComptesPage, ExpensePage } from './share/expenses.tsx'
import { DirectPage, MessagesPage, ThreadPage } from './share/messages.tsx'

export const shareRoutes: RouteList = [
  ['/messages', MessagesPage],
  ['/messages/t/:g/:fil', ThreadPage],
  ['/messages/d/:conv', DirectPage],
  ['/g/:g/comptes', ComptesPage],
  ['/g/:g/comptes/:d', ExpensePage],
  ['/g/:g/albums', AlbumsPage],
  ['/g/:g/albums/:a', AlbumPage],
]
