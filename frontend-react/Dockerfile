# Build stage
FROM node:20-alpine as build

WORKDIR /app

COPY package*.json ./
RUN npm install

COPY . .
RUN npm run build

# Production stage
FROM nginx:alpine

COPY --from=build /app/dist /usr/share/nginx/html
# Copy the template instead of the final config
COPY nginx.conf.template /etc/nginx/templates/default.conf.template

ENV PORT=8080
EXPOSE 8080

# Nginx image automatically runs envsubst on files in /etc/nginx/templates/
# if they end in .template, outputting them to /etc/nginx/conf.d/
# removing the .template suffix.
CMD ["nginx", "-g", "daemon off;"]
