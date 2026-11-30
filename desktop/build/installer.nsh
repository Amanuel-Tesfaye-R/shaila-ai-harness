!macro customInstall
  CreateShortCut "$SMPROGRAMS\Shaila Telegram Bridge.lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "--open-bridge" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0
!macroend

!macro customUnInstall
  Delete "$SMPROGRAMS\Shaila Telegram Bridge.lnk"
!macroend
