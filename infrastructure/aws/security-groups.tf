# Cada pieza tiene su grupo y solo existen los caminos de esta lista.
locals {
  # Las tareas de ECS: todas piden imágenes, claves y registros.
  clients = ["web", "api", "worker", "migrations", "topology"]

  security_groups = concat(local.clients, ["balancer", "database", "broker", "endpoints"])

  # nombre = [origen, destino, puerto]
  flows = merge(
    {
      balancer-web        = ["balancer", "web", 8080]
      balancer-api        = ["balancer", "api", 3000]
      api-database        = ["api", "database", 5432]
      worker-database     = ["worker", "database", 5432]
      migrations-database = ["migrations", "database", 5432]
      api-broker          = ["api", "broker", 5671]
      worker-broker       = ["worker", "broker", 5671]
      topology-broker     = ["topology", "broker", 443]
    },
    { for client in local.clients : "${client}-endpoints" => [client, "endpoints", 443] }
  )
}

resource "aws_security_group" "main" {
  for_each = toset(local.security_groups)

  name        = "${local.name}-${each.key}"
  description = "TaskFlow ${each.key}"
  vpc_id      = aws_vpc.main.id
}

resource "aws_vpc_security_group_egress_rule" "flow" {
  for_each = local.flows

  description                  = each.key
  security_group_id            = aws_security_group.main[each.value[0]].id
  referenced_security_group_id = aws_security_group.main[each.value[1]].id
  ip_protocol                  = "tcp"
  from_port                    = each.value[2]
  to_port                      = each.value[2]
}

resource "aws_vpc_security_group_ingress_rule" "flow" {
  for_each = local.flows

  description                  = each.key
  security_group_id            = aws_security_group.main[each.value[1]].id
  referenced_security_group_id = aws_security_group.main[each.value[0]].id
  ip_protocol                  = "tcp"
  from_port                    = each.value[2]
  to_port                      = each.value[2]
}

resource "aws_vpc_security_group_egress_rule" "s3" {
  for_each = toset(local.clients)

  description       = "${each.key}-s3"
  security_group_id = aws_security_group.main[each.key].id
  prefix_list_id    = aws_vpc_endpoint.s3.prefix_list_id
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
}

# La única entrada desde internet. El 80 solo redirige a HTTPS.
resource "aws_vpc_security_group_ingress_rule" "internet" {
  for_each = toset(["80", "443"])

  description       = "internet-${each.key}"
  security_group_id = aws_security_group.main["balancer"].id
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "tcp"
  from_port         = tonumber(each.key)
  to_port           = tonumber(each.key)
}
