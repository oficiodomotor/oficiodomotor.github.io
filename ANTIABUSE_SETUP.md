# Proteção contra abuso no cadastro

O Ofício do Motor não utiliza mais Cloudflare Turnstile/CAPTCHA no login, cadastro ou recuperação de senha.

## Proteções que continuam ativas

- A confirmação de e-mail continua obrigatória antes da criação da oficina e início do trial.
- A reserva única de e-mail e telefone na função `iniciar_trial_oficina` permanece ativa.
- O Supabase Auth aplica limites de requisições por endereço IP nos endpoints de cadastro e autenticação.
- As validações de cadastro e as regras de autorização no servidor continuam sendo aplicadas independentemente do CAPTCHA.

## Configuração do Supabase

No projeto de produção, desative a exigência de CAPTCHA em **Authentication → Bot and Abuse Protection → CAPTCHA**. Não é necessário configurar chaves Cloudflare Turnstile no aplicativo.

A remoção do CAPTCHA reduz a barreira contra cadastros e tentativas automatizadas. Mantenha a confirmação de e-mail e os limites de requisições ativos e monitore sinais de abuso.
