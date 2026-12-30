# Un PostgreSQL con las dos bases, como en Compose, con réplica en la otra zona.
resource "aws_db_subnet_group" "main" {
  name       = local.name
  subnet_ids = aws_subnet.private[*].id
}

# Lo mismo que Compose le pasa a PostgreSQL: registros sin valores ni claves.
resource "aws_db_parameter_group" "main" {
  name   = local.name
  family = "postgres18"

  dynamic "parameter" {
    for_each = {
      "log_min_duration_statement"       = "500"
      "log_parameter_max_length"         = "0"
      "log_error_verbosity"              = "terse"
      "pg_stat_statements.track_utility" = "0"
      "rds.force_ssl"                    = "1"
    }

    content {
      name  = parameter.key
      value = parameter.value
    }
  }
}

resource "aws_db_instance" "main" {
  identifier     = local.name
  engine         = "postgres"
  instance_class = var.db_instance_class

  # Solo la versión mayor: RDS aplica las menores en la ventana de mantenimiento. Con la menor fijada, el siguiente
  # "apply" intentaría bajarla, que RDS no permite, y no se podría desplegar.
  engine_version             = "18"
  auto_minor_version_upgrade = true

  allocated_storage     = 20
  max_allocated_storage = 100
  storage_type          = "gp3"
  storage_encrypted     = true

  # RDS genera la clave de administración, la guarda en Secrets Manager y la rota. No pasa por Terraform.
  username                    = "postgres"
  manage_master_user_password = true

  multi_az               = true
  db_subnet_group_name   = aws_db_subnet_group.main.name
  vpc_security_group_ids = [aws_security_group.main["database"].id]
  parameter_group_name   = aws_db_parameter_group.main.name
  publicly_accessible    = false

  backup_retention_period   = 7
  backup_window             = "07:00-07:30"
  maintenance_window        = "sun:08:00-sun:09:00"
  copy_tags_to_snapshot     = true
  deletion_protection       = true
  skip_final_snapshot       = false
  final_snapshot_identifier = "${local.name}-final"

  enabled_cloudwatch_logs_exports = ["postgresql"]

  depends_on = [aws_cloudwatch_log_group.database]
}
