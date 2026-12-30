output "balancer_dns_name" {
  description = "A dónde apunta el dominio de public_url."
  value       = aws_lb.main.dns_name
}

output "repositories" {
  description = "Dónde publica CI cada imagen."
  value       = { for name, repository in aws_ecr_repository.main : name => repository.repository_url }
}

output "run_task_network" {
  description = "La red que necesita cada tarea de una sola ejecución."
  value = {
    for task, group in { migrations = "migrations", topology = "topology", dead-letters = "worker" } : task => {
      subnets                       = aws_subnet.private[*].id
      securityGroups                = [aws_security_group.main[group].id]
    }
  }
}
