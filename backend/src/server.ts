
import cors = require("cors");
import express = require("express");
import { createServer } from "node:http";

import { ensureDirectories } from "./config/ensureDirectories";
import { IMAGES_DIR, TEMP_DIR } from "./config/paths";

import authRouter, { origemFrontend } from "./routes/auth";
import parceriasRouter from "./routes/parcerias";
import estacionamentosRouter from "./routes/estacionamentos";
import blocosRouter from "./routes/blocos";
import areaParceiroRouter, { catalogoRouter } from "./routes/areaParceiro";
import mapasRouter from "./routes/mapas";
import { camerasRouter } from "./routes/cameras";
import { monitorRouter, anexarWebSocket } from "./routes/monitor";

import { carregarClassificador } from "./services/ClassificadorVagas";
import { iniciarTodasCameras } from "./services/CameraManager";
import { iniciarMonitorDemo } from "./services/MonitorDemo";
import { migrarCamerasJSON } from "./services/MigrarCameras";

const app = express();

const porta = 3000;

const corsAutenticacao = cors({
  origin: origemFrontend ?? false,
  credentials: true
});

app.use("/auth", corsAutenticacao, express.json(), authRouter);
app.use("/parcerias", corsAutenticacao, express.json(), parceriasRouter);
app.use("/area-parceiro", corsAutenticacao, express.json(), areaParceiroRouter);

app.use(
  "/parceiros",
  corsAutenticacao,
  express.json(),
  estacionamentosRouter,
  blocosRouter
);

app.use(cors());
app.use(express.json());


app.use("/catalogo", catalogoRouter);
app.use("/mapas", mapasRouter);
app.use("/cameras", camerasRouter);
app.use("/monitorar", monitorRouter);


app.use("/imagens", express.static(IMAGES_DIR));
app.use("/temp", express.static(TEMP_DIR));


app.get("/saude", (_req, res) => {
  res.json({ status: "ok" });
});

async function iniciarServidor() {
  
  await ensureDirectories();

  
  const migracao = migrarCamerasJSON();

  if (migracao.jaExecutada) {
    console.log(
      "[SQLITE] Migração de câmeras já realizada."
    );
  } else {
    console.log(
      "[SQLITE] Migração de câmeras concluída.",
      {
        arquivosEncontrados: migracao.arquivosEncontrados,
        importadas: migracao.importadas,
        existentes: migracao.existentes
      }
    );
  }

  
  await carregarClassificador();

  console.log("Classificador de vagas carregado.");

  
  const httpServer = createServer(app);

  
  anexarWebSocket(httpServer);

  console.log(
    "WebSocket de monitoramento disponível em ws://localhost:" +
    porta +
    "/ws/monitor"
  );

  
  if (process.env.MONITOR_DEMO === "true") {
    iniciarMonitorDemo();
  }

  httpServer.listen(porta, () => {
    console.log(
      `API disponível em http://localhost:${porta}`
    );

    console.log(
      `Status da API: http://localhost:${porta}/saude`
    );

    
    void iniciarTodasCameras().catch((erro) => {
      console.error(
        "[CAMERAS] Erro ao iniciar as câmeras:",
        erro
      );
    });
  });
}

iniciarServidor().catch((erro) => {
  console.error(
    "Não foi possível iniciar o servidor:",
    erro
  );

  process.exit(1);
});
