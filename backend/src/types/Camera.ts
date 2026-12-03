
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
    BlocoID?: string | null;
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
    BlocoID?: string | null;
    Ativa: boolean;
    Status: CameraStatus;
    UltimoErro?: string;
    UltimaAnalise?: string;
}
