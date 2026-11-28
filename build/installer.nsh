; Instalação em "Arquivos de Programas" (para todos os usuários).
; A pasta do programa fica somente leitura para usuários comuns; o Sigma grava ali o .env
; (conexão MySQL e GitHub), então liberamos escrita para o grupo "Usuários".
!macro customInstall
  nsExec::ExecToLog 'icacls "$INSTDIR" /grant *S-1-5-32-545:(OI)(CI)M'
!macroend
