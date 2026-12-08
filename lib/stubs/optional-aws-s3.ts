// O exceljs traz o unzipper, que só carrega `@aws-sdk/client-s3` quando alguém lê um ZIP direto do S3.
// O Vimob não usa esse caminho e não instala o SDK; este módulo vazio existe só para o build resolver o import.
export {};
