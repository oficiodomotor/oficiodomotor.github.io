# Backup e restauração — procedimento genérico

Documento público e genérico. Ele descreve o método, sem endereços,
contas, caminhos, horários ou qualquer detalhe operacional do ambiente
real. Detalhes operacionais ficam fora do repositório público.

## Princípios

- Backup só é confiável depois de um **ensaio de restauração** em ambiente
  isolado, separado da produção. Arquivo copiado não é backup provado.
- Manter cópias em locais independentes entre si, de forma que a perda de
  um único local/dispositivo não apague todas as cópias.
- Proteger as cópias com controle de acesso e, quando aplicável,
  criptografia; a chave/senha nunca fica junto da cópia nem no repositório.
- Nunca commitar backup, manifesto de backup real ou qualquer dado de
  clientes neste repositório.
- Definir por escrito, fora daqui: o que entra no backup, com que
  frequência ele é gerado, por quanto tempo as cópias são retidas e quem
  pode acessá-las. Sem essas decisões, não há rotina de backup — só cópias
  avulsas.

## Verificação de integridade (o que o código daqui faz)

Os scripts abaixo trabalham apenas sobre um **diretório local já
existente**. Eles não acessam rede, banco de dados, armazenamento em nuvem
nem produção, não geram o backup e não restauram nada.

Gerar o manifesto (lista de arquivos com tamanho e SHA-256):

```bash
node scripts/backup-manifest.mjs --dir <diretorio-do-backup> --out manifesto.json
```

Conferir um diretório contra o manifesto (por exemplo, depois de copiar o
backup para outro local):

```bash
node scripts/backup-verify.mjs --dir <diretorio-do-backup> --manifest manifesto.json
```

- Saída `0`: íntegro. Saída `1`: divergências (arquivo faltando, alterado
  ou extra), listadas uma a uma. Saída `2`: erro de uso ou manifesto
  inválido. Use `--json` para saída estruturada.
- O manifesto pode ficar dentro do diretório: ele é excluído da própria
  lista e da conferência.
- Links simbólicos são ignorados; o manifesto cobre somente arquivos
  reais.
- Manifestos com caminhos absolutos, com `..`, duplicados ou com hashes
  malformados são recusados antes de qualquer leitura.

Integridade conferida prova que os arquivos são os mesmos de quando o
manifesto foi gerado. **Não prova** que o conteúdo é suficiente nem que a
restauração funciona.

## Ensaio de restauração (genérico)

1. Escolher uma cópia e conferir a integridade com o verificador acima.
2. Restaurar em ambiente isolado e descartável, sem tocar na produção e
   sem reutilizar credenciais de produção.
3. Conferir, nesse ambiente, os itens essenciais definidos pelo
   responsável (por exemplo: o sistema abre, os dados esperados estão
   presentes e íntegros, arquivos anexos abrem).
4. Registrar fora do repositório público: data do ensaio, cópia usada,
   resultado e tempo gasto. Se algo falhar, corrigir o processo e repetir
   o ensaio — não considerar o backup válido.
5. Descartar o ambiente de ensaio e qualquer cópia temporária criada nele.

## Testes automatizados

`tests/backup-manifest.test.ts` cobre geração e verificação usando
somente arquivos fictícios em diretório temporário: hashes corretos,
arquivo alterado/faltando/extra, manifesto antigo, manifesto adulterado
(caminho com `..`, duplicado, hash inválido) e recusa de flags de
produção/restauração. Rode com `npm test`.
