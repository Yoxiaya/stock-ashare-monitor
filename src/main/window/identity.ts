import { app } from 'electron';
import { join } from 'node:path';

export const development = app.commandLine.hasSwitch('ashare-monitor-dev');
export const displayName = development ? '随笺 Dev' : '随笺';
export const appId = development ? 'com.ashare.monitor.dev' : 'com.ashare.monitor';
export const toastClsid = development
  ? 'A4939BB7-9909-4B44-99B1-F0E93082CFD2'
  : '6C11EE78-F62A-420E-AC4A-3756148B9C01';
export const iconPath = join(__dirname, 'icon.png');
