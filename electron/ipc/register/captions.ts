import { dialog, ipcMain } from "electron";
import { setCurrentProjectPath } from "../state";
import { generateAutoCaptionsFromVideo } from "../captions/generate";
import { approveUserPath, getRecordingsDir } from "../utils";

export function registerCaptionHandlers() {
  ipcMain.handle('open-video-file-picker', async () => {
    try {
      const recordingsDir = await getRecordingsDir()
      const result = await dialog.showOpenDialog({
        title: 'Select Video File',
        defaultPath: recordingsDir,
        filters: [
          { name: 'Video Files', extensions: ['webm', 'mp4', 'mov', 'avi', 'mkv'] },
          { name: 'All Files', extensions: ['*'] }
        ],
        properties: ['openFile']
      });

      if (result.canceled || result.filePaths.length === 0) {
        return { success: false, canceled: true };
      }

      approveUserPath(result.filePaths[0])
      setCurrentProjectPath(null)
      return {
        success: true,
        path: result.filePaths[0]
      };
    } catch (error) {
      console.error('Failed to open file picker:', error);
      return {
        success: false,
        message: 'Failed to open file picker',
        error: String(error)
      };
    }
  });

  ipcMain.handle('open-audio-file-picker', async () => {
    try {
      const result = await dialog.showOpenDialog({
        title: 'Select Audio File',
        filters: [
          { name: 'Audio Files', extensions: ['mp3', 'wav', 'aac', 'm4a', 'flac', 'ogg'] },
          { name: 'All Files', extensions: ['*'] }
        ],
        properties: ['openFile']
      });

      if (result.canceled || result.filePaths.length === 0) {
        return { success: false, canceled: true };
      }

      approveUserPath(result.filePaths[0])
      return {
        success: true,
        path: result.filePaths[0]
      };
    } catch (error) {
      console.error('Failed to open audio file picker:', error);
      return {
        success: false,
        message: 'Failed to open audio file picker',
        error: String(error)
      };
    }
  });

  ipcMain.handle('generate-auto-captions', async (_, options: {
    videoPath: string
    language?: string
  }) => {
    try {
      const result = await generateAutoCaptionsFromVideo(options)
      return {
        success: true,
        cues: result.cues,
        message: result.audioSourceLabel === 'recording'
          ? `Generated ${result.cues.length} caption cues.`
          : `Generated ${result.cues.length} caption cues from the ${result.audioSourceLabel}.`,
      }
    } catch (error) {
      console.error('Failed to generate auto captions:', error)
      return {
        success: false,
        error: String(error),
        message: 'Failed to generate auto captions',
      }
    }
  })

}
