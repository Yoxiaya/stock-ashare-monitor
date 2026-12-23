[Setup]
AppId=com.ashare.monitor
AppName=随笺
AppVersion={#AppVersion}
VersionInfoVersion={#AppVersion}
VersionInfoDescription=随笺安装程序
DefaultDirName={localappdata}\Programs\随笺
PrivilegesRequired=lowest
ArchitecturesAllowed={#AppArch}
DisableProgramGroupPage=yes
DisableDirPage=auto
DisableReadyPage=yes
WizardStyle=modern
SetupIconFile={#AppSource}\resources\app\icon.ico
UninstallDisplayIcon={app}\随笺.exe
Compression=lzma2/fast
SolidCompression=yes
CloseApplications=yes
RestartApplications=no

[Languages]
Name: "zhCN"; MessagesFile: "ChineseSimplified.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "{#AppSource}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{userprograms}\随笺"; Filename: "{app}\随笺.exe"; WorkingDir: "{app}"; AppUserModelID: "com.ashare.monitor"
Name: "{userdesktop}\随笺"; Filename: "{app}\随笺.exe"; WorkingDir: "{app}"; AppUserModelID: "com.ashare.monitor"; Tasks: desktopicon

[Run]
Filename: "{app}\随笺.exe"; Description: "{cm:LaunchProgram,随笺}"; Flags: nowait postinstall skipifsilent
