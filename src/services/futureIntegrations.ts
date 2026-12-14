import { StudioProject } from '../types/studio';

/**
 * Arquitetura preparada para integração futura com Supabase (Auth, PostgreSQL e Storage).
 * Nenhum segredo ou token é armazenado no cliente.
 */
export interface RemoteSyncProvider {
  readonly providerName: 'supabase';
  isConfigured(): boolean;
  syncProject(project: StudioProject): Promise<void>;
  fetchProjects(): Promise<StudioProject[]>;
}

/**
 * Arquitetura preparada para integração futura opcional do Assistente Criativo com IA.
 * A criação e animação manual nunca dependem deste provedor.
 */
export type CreativeAssistantTask =
  | 'story-outline'
  | 'dialogue-suggestion'
  | 'character-rig-analysis'
  | 'motion-reference';

export interface CreativeAssistantRequest {
  task: CreativeAssistantTask;
  prompt: string;
  preserveOriginalArtwork: true;
}

export interface CreativeAssistantProvider {
  isConnected(): boolean;
  getCapabilityDescription(task: CreativeAssistantTask): string;
}

export const futureCreativeAssistant: CreativeAssistantProvider = {
  isConnected: () => false,
  getCapabilityDescription: (task) => {
    switch (task) {
      case 'story-outline':
        return 'Estruturação opcional de roteiros, sinopses e arcos de episódios.';
      case 'dialogue-suggestion':
        return 'Sugestões de falas mantendo a personalidade dos personagens.';
      case 'character-rig-analysis':
        return 'Análise opcional para sugerir separação articulada mantendo o desenho original intacto.';
      case 'motion-reference':
        return 'Referências opcionais de quadros-chave para caminhada, salto e expressões.';
    }
  },
};

export const futureSupabaseConfig = {
  isConfigured: (): boolean => {
    return Boolean(
      import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY
    );
  },
};
