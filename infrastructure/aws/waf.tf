# En Compose, Nginx limita por dirección. Aquí /api/ no pasa por Nginx, así que lo hace WAF, con las mismas cifras por
# minuto: 2 por segundo para ingresar y registrarse, que cuestan CPU, y 30 por segundo para toda la API.
locals {
  address_limits = {
    account-requests-per-address = { priority = 1, limit = 120, path = "^/api/v1/(users|sessions)$" }
    api-requests-per-address     = { priority = 2, limit = 1800, path = "^/api/" }
  }
}

resource "aws_wafv2_web_acl" "main" {
  name  = local.name
  scope = "REGIONAL"

  default_action {
    allow {}
  }

  # El formato de la API, menos el correlationId: WAF no puede copiar el de la petición.
  custom_response_body {
    key          = "too_many_requests"
    content_type = "APPLICATION_JSON"
    content = jsonencode({
      type   = "urn:taskflow:problem:too-many-requests"
      title  = "Too many requests in a short time"
      status = 429
      code   = "TOO_MANY_REQUESTS"
    })
  }

  dynamic "rule" {
    for_each = local.address_limits

    content {
      name     = rule.key
      priority = rule.value.priority

      action {
        block {
          custom_response {
            response_code            = 429
            custom_response_body_key = "too_many_requests"

            response_header {
              name  = "Retry-After"
              value = "60"
            }
          }
        }
      }

      statement {
        rate_based_statement {
          limit                 = rule.value.limit
          evaluation_window_sec = 60
          aggregate_key_type    = "IP"

          scope_down_statement {
            regex_match_statement {
              regex_string = rule.value.path
              field_to_match {
                uri_path {}
              }
              # La API decodifica la ruta antes de elegir: atiende /api/v1/session%73 como /sessions. Sin decodificar
              # aquí también, esa petición no contaría.
              text_transformation {
                priority = 0
                type     = "URL_DECODE"
              }
            }
          }
        }
      }

      visibility_config {
        cloudwatch_metrics_enabled = true
        metric_name                = rule.key
        sampled_requests_enabled   = false
      }
    }
  }

  visibility_config {
    cloudwatch_metrics_enabled = true
    metric_name                = local.name
    sampled_requests_enabled   = false
  }
}

resource "aws_wafv2_web_acl_association" "main" {
  resource_arn = aws_lb.main.arn
  web_acl_arn  = aws_wafv2_web_acl.main.arn
}
