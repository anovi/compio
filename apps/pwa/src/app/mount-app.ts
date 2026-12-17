import { createEditor } from '@compio/editor'
import { syncInstallPromptButtonWithBottomToolbar } from '../pwa'
import { emptyEditorPlaceholder } from '../templates'
import { createDocumentControlsPanel } from '../document-controls-panel'
import { DocumentDrawer } from '../drawer'
import { createAppContext, type AppContext } from './app-context'
import { exposeConsoleApi } from './console-api'
import { createDocumentPersistence } from './persist-document'

export async function mountApp(root: HTMLElement): Promise<AppContext> {
  const { ctx, initialDocument } = await createAppContext()
  const persistence = createDocumentPersistence(ctx)
  ctx.ui.persistence = persistence

  const controlsPanel = createDocumentControlsPanel(ctx)

  const editor = createEditor({
    parent: root,
    doc: initialDocument.content,
    isDark: ctx.theme.scheme === 'dark',
    mobileToolbar: {
      portalContainer: document.body,
      onVisibilityChange: syncInstallPromptButtonWithBottomToolbar,
    },
    extraExtensions: [
      ...emptyEditorPlaceholder(),
      controlsPanel.extensions,
      persistence.extension,
    ],
  })

  ctx.ui.editor = editor
  exposeConsoleApi(() => editor.view)
  ctx.theme.bind({ editor })

  ctx.ui.drawer = new DocumentDrawer(ctx, {
    toggleButton: controlsPanel.toggleButton,
  })

  ctx.documents.setupHashNavigation()
  return ctx
}
