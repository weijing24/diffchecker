FROM nginx:alpine
COPY index.html style.css diff.js secrets-review.js app.js json-formatter.js json-viewer.js favicon.svg /usr/share/nginx/html/
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
