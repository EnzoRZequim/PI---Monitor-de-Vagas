# APP Vaga Livre 🅿️

Câmeras filmam o estacionamento, a IA marca cada vaga como livre ou ocupada e o app mostra o mapa ao vivo.

Comandos para o **PowerShell**. Todo terminal novo começa na **pasta do projeto**.

## Primeira vez

Instale os programas, depois feche e abra o PowerShell:

```powershell
winget install Git.Git GitHub.GitLFS OpenJS.NodeJS.LTS Gyan.FFmpeg bluenviron.mediamtx
```

Baixe o projeto e instale as dependências:

```powershell
git lfs install
git clone https://github.com/EnzoRZequim/PI---Monitor-de-Vagas.git
cd PI---Monitor-de-Vagas
cd backend;  npm install; cd ..
cd Frontend; npm install; cd ..
```

Crie seu login (senha com 8 caracteres ou mais):

```powershell
cd backend
$env:ADMIN_USUARIO = "seu-usuario"; $env:ADMIN_SENHA = "sua-senha-aqui"
npx tsx src/scripts/criar-admin.ts
cd ..
```

## Rodar

Deixe cada terminal aberto.

**Em um terminal, rode o front:**

```powershell
cd Frontend
npx expo start
```

Aperte `w` para abrir no navegador (`http://localhost:8081`).

**Em outro terminal, rode o back:**

```powershell
cd backend
npm run dev
```

Pronto quando aparecer `API disponível em http://localhost:3000`.

**Em outro terminal, ligue o servidor das câmeras:**

```powershell
mediamtx
```

**Em outro terminal, ligue a câmera do Bloco A:**

```powershell
ffmpeg -re -loop 1 -i "data/images/estacionamento 2.jpg" -vf fps=25 -c:v libx264 -preset ultrafast -tune zerolatency -pix_fmt yuv420p -f rtsp -rtsp_transport tcp rtsp://localhost:8554/bloco-a
```

**Em outro terminal, ligue a câmera do Bloco B:**

```powershell
ffmpeg -re -stream_loop -1 -i data/videos/TesteVideo.mp4 -an -c:v libx264 -preset ultrafast -tune zerolatency -pix_fmt yuv420p -f rtsp -rtsp_transport tcp rtsp://localhost:8554/bloco-b
```

## Cadastrar as câmeras (primeira vez)

1. Entre em `http://localhost:8081/login` com seu login.
2. Clique no cartão **Câmeras ativas**.
3. Cadastre as duas câmeras, com intervalo **5** e **Otimizar por movimento desligado**:

| Nome | Mapa | URL do vídeo |
|------|------|--------------|
| Câmera Bloco A | teste2 | `rtsp://localhost:8554/bloco-a` |
| Câmera Bloco B | TesteVideo | `rtsp://localhost:8554/bloco-b` |

O selo fica verde (**Ao vivo**). Depois disso o backend liga as câmeras sozinho.

## Ver funcionando

Abra **Acessar Locais › Instituto Mauá › IMT - São Caetano**. Os Blocos A e B mostram a ocupação medida pela IA, e o mapa de cada bloco se atualiza sozinho.

## Testar com um mapa novo

1. Crie o mapa em **Mapas e IA › Editor de mapas**. A imagem fica salva em `data/images/<ID do mapa>.jpg`.
2. Em outro terminal, transforme essa imagem numa câmera (troque `<ID do mapa>` nos dois lugares):

```powershell
ffmpeg -re -loop 1 -i data/images/<ID do mapa>.jpg -vf "fps=25,scale=trunc(iw/2)*2:trunc(ih/2)*2" -c:v libx264 -preset ultrafast -tune zerolatency -pix_fmt yuv420p -f rtsp -rtsp_transport tcp rtsp://localhost:8554/<ID do mapa>
```

3. Na aba **Câmeras**, cadastre uma câmera com esse mapa e a URL `rtsp://localhost:8554/<ID do mapa>`.
4. Para o mapa aparecer em **Acessar Locais**: em **Locais**, edite o local, clique em **+ adicionar bloco**, crie o bloco e clique no ícone de mapa dele. Na aba Câmeras, clique em **Usar no <bloco>** na câmera do passo 3.

## Problemas

| Problema | Solução |
|----------|---------|
| `EADDRINUSE ... :3000` | Já tem um backend aberto. Feche o outro terminal ou rode `Stop-Process -Id (Get-NetTCPConnection -LocalPort 3000 -State Listen).OwningProcess`. |
| Login: "8 a 256 caracteres" | Senha curta. Use 8 caracteres ou mais. |
| Login: "Já existe um administrador" | Esse usuário já existe. Use outro nome. |
| Câmera em **Erro** | Confira se os terminais das câmeras estão abertos. |
| Câmera **Ao vivo** sem análise nova | Clique em **Reiniciar** na câmera. |
| `ffmpeg` ou `mediamtx` não reconhecido | Feche e abra o PowerShell. |
| Backend fecha com outro erro | Rode `git lfs pull` (faltam os modelos da IA). |
| `npm audit` mostra vulnerabilidades | Normal. Não rode `npm audit fix --force`. |

O login e as câmeras ficam só neste PC (`data/`, fora do git). Locais e blocos criados na área do parceiro ficam só no navegador.
