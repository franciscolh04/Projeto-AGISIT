# Build stage
FROM node:20-alpine

WORKDIR /app

# Copy package files
COPY package*.json ./

# Install dependencies
RUN npm install

# Copy .env file for build-time environment variables
COPY .env .env

# Copy source code
COPY . .

# Build the application with environment variables
RUN npm run build

# Expose port
EXPOSE 5173

# Use Vite preview server (production-like but still Vite)
CMD ["npm", "run", "preview", "--", "--host", "--port", "5173"]