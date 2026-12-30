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
Filename: "{app}\随笺.exe"; Flags: nowait skipifnotsilent; Check: RestartAfterUpdate

[Code]
const
  SynchronizeAccess = $00100000;
  ExitTimeoutMs = 60000;

function OpenProcess(Access: Cardinal; Inherit: Boolean; Id: Cardinal): THandle;
  external 'OpenProcess@kernel32.dll stdcall';
function WaitForSingleObject(Handle: THandle; Timeout: Cardinal): Cardinal;
  external 'WaitForSingleObject@kernel32.dll stdcall';
function CloseHandle(Handle: THandle): Boolean;
  external 'CloseHandle@kernel32.dll stdcall';

function InitializeSetup(): Boolean;
var
  ParentId: Integer;
  Parent: THandle;
begin
  Result := True;
  ParentId := StrToIntDef(ExpandConstant('{param:SUIJIANPID|0}'), 0);
  if ParentId <= 0 then Exit;
  Parent := OpenProcess(SynchronizeAccess, False, ParentId);
  if Parent = 0 then Exit;
  try
    Result := WaitForSingleObject(Parent, ExitTimeoutMs) = 0;
  finally
    CloseHandle(Parent);
  end;
end;

function RestartAfterUpdate(): Boolean;
begin
  Result := ExpandConstant('{param:SUIJIANRESTART|0}') = '1';
end;
