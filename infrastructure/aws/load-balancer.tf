# El balanceador reparte: /api/ va a la API y lo demás a la web, que es Nginx. La API no publica nada más.
# EXC-007: es la puerta de entrada de una web pública.
#trivy:ignore:AVD-AWS-0053
resource "aws_lb" "main" {
  name                       = local.name
  load_balancer_type         = "application"
  subnets                    = aws_subnet.public[*].id
  security_groups            = [aws_security_group.main["balancer"].id]
  drop_invalid_header_fields = true
  enable_deletion_protection = true
  # Menos que los 30 s de Nginx (keepalive_timeout) y que los 72 s de la API: si el destino cierra primero, el
  # balanceador puede usar una conexión que ya se está cerrando y responder 502.
  idle_timeout = 25

  access_logs {
    bucket  = aws_s3_bucket.access_logs.id
    enabled = true
  }

  # Al activar los registros, el balanceador prueba que puede escribir.
  depends_on = [aws_s3_bucket_policy.access_logs]
}

# Dos grupos por servicio: ECS pone la versión nueva en el que está libre y mueve el tráfico.
locals {
  targets = {
    # /health/ready mira la base. Son 150 s de fallos seguidos antes de reemplazar una copia: más de lo que tarda RDS en
    # cambiar de zona (hasta 120 s), porque la copia se recupera sola.
    api = { port = 3000, health = "/health/ready", interval = 15, failures = 10 }
    web = { port = 8080, health = "/", interval = 10, failures = 3 }
  }
  target_groups = merge([
    for service, target in local.targets : {
      for color in ["blue", "green"] : "${service}-${color}" => target
    }
  ]...)
}

resource "aws_lb_target_group" "main" {
  for_each = local.target_groups

  name                 = "${local.name}-${each.key}"
  port                 = each.value.port
  protocol             = "HTTP"
  target_type          = "ip"
  vpc_id               = aws_vpc.main.id
  deregistration_delay = 20

  health_check {
    path                = each.value.health
    interval            = each.value.interval
    timeout             = 5
    healthy_threshold   = 2
    unhealthy_threshold = each.value.failures
  }
}

resource "aws_lb_listener" "http" {
  load_balancer_arn = aws_lb.main.arn
  port              = 80
  protocol          = "HTTP"

  default_action {
    type = "redirect"
    redirect {
      port        = "443"
      protocol    = "HTTPS"
      status_code = "HTTP_301"
    }
  }
}

resource "aws_lb_listener" "https" {
  load_balancer_arn = aws_lb.main.arn
  port              = 443
  protocol          = "HTTPS"
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-Res-PQ-2025-09"
  certificate_arn   = var.certificate_arn

  # Las respuestas de la API no pasan por Nginx: el balanceador les pone las cabeceras. La web ya trae las suyas.
  routing_http_response_strict_transport_security_header_value = "max-age=31536000"
  routing_http_response_x_content_type_options_header_value    = "nosniff"
  routing_http_response_x_frame_options_header_value           = "DENY"

  default_action {
    type = "fixed-response"
    fixed_response {
      content_type = "text/plain"
      status_code  = "404"
    }
  }
}

resource "aws_lb_listener_rule" "main" {
  for_each = { api = { priority = 10, path = "/api/*" }, web = { priority = 20, path = "/*" } }

  listener_arn = aws_lb_listener.https.arn
  priority     = each.value.priority

  action {
    type = "forward"
    forward {
      target_group {
        arn    = aws_lb_target_group.main["${each.key}-blue"].arn
        weight = 100
      }
      target_group {
        arn    = aws_lb_target_group.main["${each.key}-green"].arn
        weight = 0
      }
    }
  }

  condition {
    path_pattern {
      values = [each.value.path]
    }
  }

  # En cada despliegue ECS cambia los pesos: Terraform no los debe devolver a como estaban.
  lifecycle {
    ignore_changes = [action]
  }
}
