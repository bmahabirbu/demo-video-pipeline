---
title: 'Verifying #20415: pick the port to open in the browser'
---

## Script

### open-containers

I started a container publishing two ports, a single-port container and a stopped one, then opened Containers. | The running containers are listed with their ports.

### multi-kebab

I opened the menu of the two-port container. | Both published ports are listed under Open Browser, and I rest on the second one.

### single-kebab

I opened the menu of the single-port container. | Open Browser is a single item, with no port list.

### stopped-kebab

I opened the menu of the stopped container. | There is no Open Browser item.

### multi-details

I opened the details of the two-port container. | The header shows Open Browser as a dropdown.

### multi-dropdown

I opened the Open Browser dropdown. | Both published ports are listed, and I rest on the second one.

### single-details

I opened the details of the single-port container. | Open Browser is a direct button, with no port list.

### stopped-details

I opened the details of the stopped container. | Open Browser is shown disabled.
