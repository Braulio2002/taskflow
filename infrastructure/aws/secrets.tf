# Las claves del ADR 0009, una por secreto. Se generan al aplicar y no quedan en el estado ni en el plan.
locals {
  generated_secrets = toset([
    "postgres_migrations", "postgres_api", "postgres_worker",
    "rabbitmq_api", "rabbitmq_worker", "rabbitmq_operator",
    "jwt_signing_key",
  ])

  generated_arns = { for name, secret in aws_secretsmanager_secret.generated : name => secret.arn }

  secret_arns = merge(local.generated_arns, {
    postgres_admin = "${aws_db_instance.main.master_user_secret[0].secret_arn}:password::"
    rabbitmq_admin = aws_secretsmanager_secret.broker_admin.arn
  })
}

ephemeral "random_password" "generated" {
  for_each = local.generated_secrets

  length  = 48
  special = false
}

resource "aws_secretsmanager_secret" "generated" {
  for_each = local.generated_secrets

  name       = "${local.name}/${each.key}"
  kms_key_id = aws_kms_key.main.arn
}

resource "aws_secretsmanager_secret_version" "generated" {
  for_each = aws_secretsmanager_secret.generated

  secret_id = each.value.id
  # La referencia va entre paréntesis: en una sola línea, el control de claves la toma por una clave escrita.
  secret_string_wo = (
    ephemeral.random_password.generated[each.key].result
  )
  secret_string_wo_version = var.secrets_version
}

resource "aws_secretsmanager_secret" "broker_admin" {
  name       = "${local.name}/rabbitmq_admin"
  kms_key_id = aws_kms_key.main.arn
}

resource "aws_secretsmanager_secret_version" "broker_admin" {
  secret_id     = aws_secretsmanager_secret.broker_admin.id
  secret_string = random_password.broker_admin.result
}
