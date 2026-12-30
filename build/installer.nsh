; Aurora Music 自定义 NSIS 安装 / 卸载脚本
;
; 用户数据统一放在「安装目录\AuroraData」。electron-builder 默认的升级流程会先运行旧版卸载程序，
; 它会把整个安装目录（$INSTDIR）删掉；所以这里在卸载阶段把 AuroraData 临时挪到 %TEMP%，
; 新版安装程序装完文件后再由 customInstall 放回原位，保证软件内升级不丢配置、均衡器音效、缓存。
;
; 普通（非升级）卸载时不做备份，数据随安装目录一起删除；如需保留请先在软件里「导出配置」。

!include "LogicLib.nsh"

; 升级/安装前关闭正在运行的旧版软件：
; electron-builder 默认按「进程路径以 $INSTDIR 开头」查找旧程序，但更新包缓存在
; $INSTDIR\AuroraData\updates，安装包自身也在 $INSTDIR 下，会被误判为未关闭的程序，
; 反复强杀失败后弹出「Aurora Music 无法关闭」。这里改为只按进程名结束 Aurora Music.exe（含子进程）。
!macro customCheckAppRunning
  nsExec::Exec `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "for($$i=0; $$i -lt 10; $$i++){ $$p = Get-CimInstance Win32_Process | Where-Object { $$_.Name -eq 'Aurora Music.exe' }; if(-not $$p){ exit 0 }; $$p | ForEach-Object { try { Stop-Process -Id $$_.ProcessId -Force -ErrorAction SilentlyContinue } catch {} }; Start-Sleep -Milliseconds 400 }; exit 1"`
  Pop $R0
!macroend

!macro customRemoveFiles
  ; 仅升级（--updated，由新版安装程序调用旧卸载程序时传入）才保护数据目录
  ${if} ${isUpdated}
    ${if} ${FileExists} "$INSTDIR\AuroraData\*.*"
      RMDir /r "$TEMP\AuroraDataKeep"
      Rename "$INSTDIR\AuroraData" "$TEMP\AuroraDataKeep"
    ${endif}
  ${endif}

  ; ===== 以下是 electron-builder 默认的文件删除逻辑（照抄自 templates/nsis/uninstaller.nsh） =====
  ${if} ${isUpdated}
    CreateDirectory "$PLUGINSDIR\old-install"

    Push ""
    Call un.atomicRMDir
    Pop $R0

    ${if} $R0 != 0
      DetailPrint "File is busy, aborting: $R0"

      # Attempt to restore previous directory
      Push ""
      Call un.restoreFiles
      Pop $R0

      Abort `Can't rename "$INSTDIR" to "$PLUGINSDIR\old-install".`
    ${endif}
  ${endif}

  # Move out of $INSTDIR so it can be removed
  SetOutPath $TEMP
  # Remove all files (or remaining shallow directories from the block above)
  RMDir /r $INSTDIR
!macroend

!macro customInstall
  ; 升级安装收尾：把卸载阶段临时保存的 AuroraData 放回安装目录
  ${if} ${FileExists} "$TEMP\AuroraDataKeep\*.*"
    ${if} ${FileExists} "$INSTDIR\AuroraData\*.*"
      ; 安装目录里已经有数据（异常残留场景），以新目录为准，清掉旧备份
      RMDir /r "$TEMP\AuroraDataKeep"
    ${else}
      Rename "$TEMP\AuroraDataKeep" "$INSTDIR\AuroraData"
    ${endif}
  ${endif}
!macroend