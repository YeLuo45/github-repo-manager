const { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage } = require('electron')
const path = require('path')
const log = require('electron-log')

// Configure logging
log.transports.file.level = 'info'
log.transports.file.maxSize = 10 * 1024 * 1024
log.info('Application starting...')

// Global exception handler
process.on('uncaughtException', (error) => {
  log.error('Uncaught Exception:', error)
  app.exit(1)
})

process.on('unhandledRejection', (reason, promise) => {
  log.error('Unhandled Rejection at:', promise, 'reason:', reason)
})

let mainWindow = null
let tray = null

const isDev = process.env.NODE_ENV !== 'production' || !app.isPackaged

function createWindow() {
  log.info('Creating main window...')
  
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    title: 'GitHub Repo Manager',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    },
    show: false
  })

  mainWindow.once('ready-to-show', () => {
    mainWindow.show()
    log.info('Main window shown')
  })

  if (isDev) {
    mainWindow.loadURL('http://localhost:5173')
    mainWindow.webContents.openDevTools()
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'))
  }

  mainWindow.on('close', (event) => {
    if (!app.isQuitting) {
      event.preventDefault()
      mainWindow.hide()
      log.info('Window hidden to tray')
    }
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

function createTray() {
  // Create a simple tray icon (16x16 data URL)
  const iconDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAABHNCSVQICAgIfAhkiAAAAAlwSFlzAAAAdgAAAHYBTnsmCAAAABl0RVh0U29mdHdhcmUAd3d3Lmlua3NjYXBlLm9yZ5vuPBoAAADSSURBVDiNpZMxDoJAEEV/ICxsLCxsLCxsLCwsLBys7OzsLPwALGyM7CysLGzEA4YgJOKLTHa3m93Z+AFcMHPM7soMnE0xxc0MHC0xxg0MDHEmxBgXYqwlxrhijAuqS/AE5i8S+k+ADXBkZrPZ5gJgDnwAb+AF2DPGWOu0A9bMbK9xvwGsmdk2l38B1sxs2+kAHIA5cMuPmS5g7YH/C6z1Y6YPsGZmcxLd6zG9gZlNwH3NfwOYi4iIiIiIiMif+gJ0q3Yq1o4r5AAAAABJRU5ErkJggg=='
  
  try {
    const icon = nativeImage.createFromDataURL(iconDataUrl)
    tray = new Tray(icon)
  } catch (e) {
    log.warn('Could not create tray icon:', e)
    return
  }

  const contextMenu = Menu.buildFromTemplate([
    {
      label: '显示主窗口',
      click: () => {
        if (mainWindow) {
          mainWindow.show()
          mainWindow.focus()
        }
      }
    },
    { type: 'separator' },
    {
      label: '拉取所有仓库',
      click: () => {
        if (mainWindow) {
          mainWindow.webContents.send('trigger-pull-all')
        }
      }
    },
    {
      label: '构建所有仓库',
      click: () => {
        if (mainWindow) {
          mainWindow.webContents.send('trigger-build-all')
        }
      }
    },
    { type: 'separator' },
    {
      label: '退出',
      click: () => {
        app.isQuitting = true
        app.quit()
      }
    }
  ])

  tray.setToolTip('GitHub Repo Manager')
  tray.setContextMenu(contextMenu)

  tray.on('double-click', () => {
    if (mainWindow) {
      mainWindow.show()
      mainWindow.focus()
    }
  })

  log.info('Tray created')
}

function setupIPC() {
  // Window controls
  ipcMain.handle('window:minimize', () => {
    if (mainWindow) mainWindow.minimize()
  })

  ipcMain.handle('window:maximize', () => {
    if (mainWindow) {
      if (mainWindow.isMaximized()) {
        mainWindow.unmaximize()
      } else {
        mainWindow.maximize()
      }
    }
  })

  ipcMain.handle('window:close', () => {
    if (mainWindow) mainWindow.close()
  })

  ipcMain.handle('window:isMaximized', () => {
    return mainWindow ? mainWindow.isMaximized() : false
  })

  // App info
  ipcMain.handle('app:getPath', (event, name) => {
    return app.getPath(name)
  })

  ipcMain.handle('app:getVersion', () => {
    return app.getVersion()
  })

  log.info('IPC handlers registered')
}

app.whenReady().then(() => {
  log.info('App ready')
  setupIPC()
  createWindow()
  createTray()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('before-quit', () => {
  log.info('Application quitting...')
  app.isQuitting = true
})
