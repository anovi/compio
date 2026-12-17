import type { EditorInstance } from '@compio/editor'
import type { DocumentDrawer } from '../drawer'
import {
  AppPreferencesStore,
  DocumentRepository,
  DocumentSession,
  type ActiveDocument,
} from '../documents'
import DEFAULT_DOC from './default-document.txt?raw'
import { createDocumentActions, type DocumentActions } from './document-actions'
import type { DocumentPersistence } from './persist-document'
import { createThemeController, type ThemeController } from './theme-controller'

export type AppContext = {
  readonly repository: DocumentRepository
  readonly preferencesStore: AppPreferencesStore
  readonly session: DocumentSession
  /** Content of the welcome document; it isn't synced until edited. */
  readonly starterContent: string
  documents: DocumentActions
  theme: ThemeController
  ui: {
    editor: EditorInstance | null
    drawer: DocumentDrawer | null
    persistence: DocumentPersistence | null
  }
}

export type CreateAppContextOptions = {
  firstDocumentContent?: string
}

export async function createAppContext(
  options: CreateAppContextOptions = {},
): Promise<{ ctx: AppContext; initialDocument: ActiveDocument }> {
  const repository = new DocumentRepository()
  const preferencesStore = new AppPreferencesStore()
  const starterContent = options.firstDocumentContent ?? DEFAULT_DOC
  const session = new DocumentSession({
    repository,
    preferencesStore,
    firstDocumentContent: starterContent,
  })
  const theme = await createThemeController(preferencesStore)

  const ctx: AppContext = {
    repository,
    preferencesStore,
    session,
    starterContent,
    theme,
    documents: null as unknown as DocumentActions,
    ui: { editor: null, drawer: null, persistence: null },
  }

  ctx.documents = createDocumentActions(ctx)
  const initialDocument = await session.initialize()

  return { ctx, initialDocument }
}
