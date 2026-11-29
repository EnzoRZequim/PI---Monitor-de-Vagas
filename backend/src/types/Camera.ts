export type CameraStatus =
    | "PARADA"
    | "CONECTANDO"
    | "RODANDO"
    | "RECONECTANDO"
    | "ERRO";

export interface Camera {
    ID: string;
    Nome: string;
    MapaID: string;
    URL: string;
    IntervaloSegundos: number;
    UsarMascara: boolean;
    OtimizarMovimento: boolean;
    Ativa: boolean;
}

export interface StatusCamera {
    ID: string;
    Nome: string;
    MapaID: string;
    Ativa: boolean;
    Status: CameraStatus;
    UltimoErro?: string;
    UltimaAnalise?: string;
}